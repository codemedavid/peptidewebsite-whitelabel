// Customer referrals: the shared, pure rules behind the referral program.
//
// How it works, end to end:
//   1. Every shopper with an account gets a personal code (MARIA7K2P) and a
//      share link (https://store/?ref=MARIA7K2P) on My Account.
//   2. A NEW customer types the code (or arrives through the link, which fills
//      it in) in the checkout's ordinary "Discount code" box and gets the
//      owner's friend discount.
//   3. Once that order reaches the owner's trigger status, the referrer earns
//      their reward: a single-use voucher code, or store credit. Both are
//      spent through the same Discount code box.
//
// Framework-free on purpose (no DB, no "use server"): the checkout, the admin
// and the server placement import the SAME math, so the discount a shopper is
// shown is the discount the server charges (lib/storefront/promo.ts pattern).

import type { PromoCode } from "@/storefront/types";

export type ReferralRewardKind = "voucher" | "credit";
export type ReferralTrigger = "confirmed" | "delivered";

export type ReferralProgram = {
  /** The owner's switch. Off = no codes accepted, no share card shown. */
  enabled: boolean;
  /** What the new customer gets off their first order. */
  friendType: "fixed" | "percent";
  friendValue: number;
  friendMinPurchase: number;
  /** What the referrer earns once the friend's order qualifies. */
  rewardKind: ReferralRewardKind;
  rewardAmount: number;
  /** Minimum order to spend a reward voucher (vouchers only). */
  voucherMinPurchase: number;
  /** When the reward is earned: owner confirms the order, or it is delivered. */
  rewardOn: ReferralTrigger;
};

export const DEFAULT_REFERRAL_PROGRAM: ReferralProgram = {
  enabled: false,
  friendType: "fixed",
  friendValue: 100,
  friendMinPurchase: 0,
  rewardKind: "voucher",
  rewardAmount: 100,
  voucherMinPurchase: 0,
  rewardOn: "confirmed",
};

const MAX_AMOUNT = 1_000_000;

function wholeAmount(v: unknown, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(MAX_AMOUNT, Math.round(n)));
}

/** Coerce stored/admin input into a safe program. Absent = the defaults, off. */
export function normalizeReferralProgram(input: unknown): ReferralProgram {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_REFERRAL_PROGRAM;
  const friendType = o.friendType === "percent" ? "percent" : "fixed";
  const friendValue = wholeAmount(o.friendValue, d.friendValue);
  return {
    enabled: o.enabled === true,
    friendType,
    // A percentage over 100 would discount more than the cart.
    friendValue: friendType === "percent" ? Math.min(100, friendValue) : friendValue,
    friendMinPurchase: wholeAmount(o.friendMinPurchase, d.friendMinPurchase),
    rewardKind: o.rewardKind === "credit" ? "credit" : "voucher",
    rewardAmount: wholeAmount(o.rewardAmount, d.rewardAmount),
    voucherMinPurchase: wholeAmount(o.voucherMinPurchase, d.voucherMinPurchase),
    rewardOn: o.rewardOn === "delivered" ? "delivered" : "confirmed",
  };
}

/** Why the owner can't switch the program on yet, or null when it is complete. */
export function referralProgramProblem(p: ReferralProgram): string | null {
  if (p.friendValue <= 0) return "Set what the new customer gets off their first order.";
  if (p.rewardAmount <= 0) return "Set what the customer who shares their code earns.";
  return null;
}

/** On AND complete: the only state in which referral codes are accepted. */
export function referralProgramLive(p: ReferralProgram): boolean {
  return p.enabled && referralProgramProblem(p) === null;
}

// ── Codes ────────────────────────────────────────────────────────────────────

/** No 0/O, 1/I/L: codes are read aloud and typed from screenshots. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const STORE_CREDIT_CODE = "STORE-CREDIT";
export const VOUCHER_PREFIX = "RW-";
const REFERRAL_CODE_RE = /^[A-Z0-9]{4,16}$/;
const VOUCHER_CODE_RE = /^RW-[A-Z0-9]{6}$/;

/** Uniform in [0, 1) from the platform CSPRNG (browser and Node both have it). */
function secureRandom(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 0x1_0000_0000;
}

export function randomCodeChars(n: number, rand: () => number = secureRandom): string {
  let out = "";
  for (let i = 0; i < n; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return out;
}

/** A personal referral code: up to 6 letters of the first name + 4 random. */
export function mintReferralCode(name: string, rand: () => number = secureRandom): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  const letters = first
    .normalize("NFD")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 6);
  return `${letters.length >= 2 ? letters : "FRIEND"}${randomCodeChars(4, rand)}`;
}

/** A single-use reward voucher code, e.g. RW-7K2P9X. */
export function mintVoucherCode(rand: () => number = secureRandom): string {
  return `${VOUCHER_PREFIX}${randomCodeChars(6, rand)}`;
}

export function cleanRewardCode(code: unknown): string {
  return String(code ?? "").trim().toUpperCase().slice(0, 32);
}

export function isStoreCreditCode(code: string): boolean {
  return cleanRewardCode(code) === STORE_CREDIT_CODE;
}

export function isVoucherCode(code: string): boolean {
  return VOUCHER_CODE_RE.test(cleanRewardCode(code));
}

export function isReferralCodeShape(code: string): boolean {
  return REFERRAL_CODE_RE.test(cleanRewardCode(code));
}

/** The code in a `?ref=` landing link, or null when absent or malformed. */
export function parseRefParam(search: string): string | null {
  try {
    const code = cleanRewardCode(new URLSearchParams(search).get("ref"));
    return code && isReferralCodeShape(code) ? code : null;
  } catch {
    return null;
  }
}

export function referralShareUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/?ref=${encodeURIComponent(code)}`;
}

// ── Discounts as PromoCode rows ──────────────────────────────────────────────
// Each reward is expressed as a PromoCode so the checkout's existing validity
// and amount math (promoCodeError / promoDiscountAmount) applies unchanged.

function promoRow(id: string, code: string, type: "fixed" | "percent", value: number, minPurchase: number): PromoCode {
  return { id, code, type, value, minPurchase, usageLimit: null, used: 0, expiry: null, active: true };
}

/** The new customer's first-order discount for a referral code. */
export function referralFriendPromo(program: ReferralProgram, code: string): PromoCode {
  return promoRow(`ref:${code}`, code, program.friendType, program.friendValue, program.friendMinPurchase);
}

export function voucherPromo(code: string, amount: number, minPurchase: number): PromoCode {
  return promoRow(`rw:${code}`, code, "fixed", amount, minPurchase);
}

export function storeCreditPromo(balance: number): PromoCode {
  return promoRow("credit", STORE_CREDIT_CODE, "fixed", Math.max(0, balance), 0);
}

export type RewardCodeKind = "referral" | "voucher" | "credit";

export function rewardLabel(kind: RewardCodeKind, code: string): string {
  if (kind === "credit") return "Store credit";
  if (kind === "voucher") return `Reward voucher · ${code}`;
  return `Referral discount · ${code}`;
}

/** "₱100 off" / "10% off" for the share card and the admin preview. */
export function friendOfferText(program: ReferralProgram, currency: string): string {
  return program.friendType === "percent"
    ? `${program.friendValue}% off`
    : `${currency}${program.friendValue.toLocaleString()} off`;
}

export function rewardOfferText(program: ReferralProgram, currency: string): string {
  const amount = `${currency}${program.rewardAmount.toLocaleString()}`;
  return program.rewardKind === "credit" ? `${amount} store credit` : `a ${amount} voucher`;
}

/**
 * The short header note next to the account icon. Same fixed amount both
 * ways reads as one offer ("Earn ₱100 for you and a friend"); otherwise it
 * leads with what the shopper earns.
 */
export function referralNudgeText(program: ReferralProgram, currency: string): string {
  const reward = `${currency}${program.rewardAmount.toLocaleString()}`;
  if (program.friendType === "fixed" && program.friendValue === program.rewardAmount) {
    return `Earn ${reward} for you and a friend`;
  }
  return `Invite a friend, earn ${reward}`;
}

/** The ready-to-paste message on the share card. */
export function referralShareMessage(storeName: string, program: ReferralProgram, currency: string, url: string): string {
  const store = storeName.trim() || "this store";
  const min =
    program.friendMinPurchase > 0 ? ` on orders of ${currency}${program.friendMinPurchase.toLocaleString()} or more` : "";
  return `Get ${friendOfferText(program, currency)} your first order at ${store}${min}. Use my link: ${url}`;
}

// ── Settlement ───────────────────────────────────────────────────────────────

const PAST_CONFIRMED = ["confirmed", "processing", "shipped", "delivered"] as const;

/** The order statuses at which the referrer's reward is due. */
export function referralDueStatuses(trigger: ReferralTrigger): readonly string[] {
  return trigger === "delivered" ? ["delivered"] : PAST_CONFIRMED;
}

/** Has the friend's order reached the point where the referrer is rewarded? */
export function referralRewardDue(status: string, trigger: ReferralTrigger): boolean {
  return referralDueStatuses(trigger).includes(status);
}

/**
 * Does the friend's order no longer count? Cancelled, or deleted for good
 * (`missing`). A TRASHED order is not dead: the trash is an undo, so its
 * referral and any reward it spent wait untouched until it is restored or
 * purged.
 */
export function referralVoided(status: string | null, missing: boolean): boolean {
  return missing || status === "cancelled";
}

// ── Contacts (self-referral + first-order checks) ────────────────────────────

export function contactEmail(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

/** Last 10 digits, so +63 917…, 0917… and 917… are the same phone. */
export function contactPhone(v: unknown): string {
  const digits = String(v ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : "";
}

export function sameContact(
  a: { email?: string; phone?: string },
  b: { email?: string; phone?: string },
): boolean {
  const ea = contactEmail(a.email);
  const pa = contactPhone(a.phone);
  return (!!ea && ea === contactEmail(b.email)) || (!!pa && pa === contactPhone(b.phone));
}

/** A shipping address reduced to lowercase letters and digits, so spacing and
 *  punctuation differences still match. Too short to be distinctive → "". */
export function contactAddress(v: unknown): string {
  const flat = String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return flat.length >= 10 ? flat : "";
}

/** Store-credit balance from ledger lines: credit lines that aren't voided. */
export function creditBalance(lines: { kind: string; amount: number; voidedAt: Date | string | null }[]): number {
  return Math.max(
    0,
    lines.reduce((s, l) => (l.kind === "credit" && !l.voidedAt ? s + l.amount : s), 0),
  );
}
