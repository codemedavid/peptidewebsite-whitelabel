import type { ShopOrderItem, ShopRaffle } from "@shop-contract";

/**
 * The raffle promo on the PHONE. Mirrors the pure rules in the website's
 * src/lib/storefront/raffle.ts (the app can't import website code): the
 * server ships the WINDOW (ShopCatalog.raffle), the phone's clock decides
 * whether it is live, and every charged amount comes from the server quote.
 * Display only; the server re-checks slots at quote and placement.
 */

export const RAFFLE_MAX_SLOTS = 20;
export const RAFFLE_SLOT_NAME = "Raffle slot";
/** The raffle's own accent: a prize-gold, the same in every store theme. */
export const RAFFLE_GOLD = "#f5b301";
export const RAFFLE_GOLD_INK = "#3a2a00";

/** Gold-ink text that stays readable: dark ink on light themes, the gold itself on dark ones. */
export function raffleInk(scheme: "light" | "dark"): string {
  return scheme === "dark" ? RAFFLE_GOLD : "#8a5a00";
}

/** Live iff `now` is in [startsAt, endsAt). */
export function isRaffleLive(r: ShopRaffle | null | undefined, now: number): boolean {
  if (!r || !r.id) return false;
  const start = Date.parse(r.startsAt);
  const end = Date.parse(r.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return now >= start && now < end;
}

export function clampSlots(n: unknown): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(RAFFLE_MAX_SLOTS, v);
}

/** May this cart buy slots? `hasProducts` = the cart has product lines. */
export function slotsAllowed(r: Pick<ShopRaffle, "slotPrice" | "slotSales">, hasProducts: boolean): boolean {
  if (r.slotPrice <= 0) return false;
  if (r.slotSales === "standalone") return true;
  return r.slotSales === "with_order" && hasProducts;
}

/** Earned tickets for a product spend (cent-rounded, like the website). */
export function ticketsEarned(r: Pick<ShopRaffle, "ticketEvery">, productSubtotal: number): number {
  if (r.ticketEvery <= 0 || !(productSubtotal > 0)) return 0;
  return Math.floor(Math.round(productSubtotal * 100) / Math.round(r.ticketEvery * 100));
}

export type RaffleProgress = { earned: number; toNext: number; fraction: number };

/** Progress to the next earned ticket, or null when spending earns nothing. */
export function raffleProgress(r: Pick<ShopRaffle, "ticketEvery">, productSubtotal: number): RaffleProgress | null {
  if (r.ticketEvery <= 0) return null;
  const sub = Math.max(0, productSubtotal);
  const earned = ticketsEarned(r, sub);
  const next = (earned + 1) * r.ticketEvery;
  const toNext = Math.max(0, Math.round((next - sub) * 100) / 100);
  const fraction = Math.max(0, Math.min(1, 1 - toNext / r.ticketEvery));
  return { earned, toNext, fraction };
}

/** "HIFU", "HIFU + 2 more prizes", or "" with no prizes. */
export function prizeHeadline(r: Pick<ShopRaffle, "prizes">): string {
  const [first, ...rest] = r.prizes;
  if (!first) return "";
  if (rest.length === 0) return first.name;
  return `${first.name} + ${rest.length} more ${rest.length === 1 ? "prize" : "prizes"}`;
}

export type RafflePhoto = { uri: string; prize: string };

/**
 * Every prize photo for the sheet's carousel, in prize order: each prize's
 * main `image`, then its extra `images`, blanks skipped. Each photo carries
 * its prize's name. Older servers send no `images`: just the main photos.
 */
export function rafflePhotos(r: Pick<ShopRaffle, "prizes">): RafflePhoto[] {
  return r.prizes.flatMap((p) =>
    [p.image, ...(Array.isArray(p.images) ? p.images : [])]
      .map((u) => (typeof u === "string" ? u.trim() : ""))
      .filter(Boolean)
      .map((uri) => ({ uri, prize: p.name })),
  );
}

/** "Prizes: HIFU · Facial" (several prizes), "🎁 HIFU" (no photos at all), else null. */
export function prizeNamesLine(r: Pick<ShopRaffle, "prizes">, hasPhotos: boolean): string | null {
  const names = r.prizes.map((p) => p.name).filter(Boolean).join(" · ");
  if (!names) return null;
  if (!hasPhotos) return `🎁 ${names}`;
  return r.prizes.length > 1 ? `Prizes: ${names}` : null;
}

/** The bubble line: "Chance to win HIFU". */
export function chanceToWinText(r: Pick<ShopRaffle, "prizes">): string {
  const head = prizeHeadline(r);
  return head ? `Chance to win ${head}` : "Join the raffle";
}

const entries = (n: number) => (n === 1 ? "entry" : "entries");

/** The cart nudge. `money` formats an amount in the store currency. */
export function raffleNudgeText(r: Pick<ShopRaffle, "prizes">, progress: RaffleProgress | null, money: (n: number) => string): string {
  const head = r.prizes[0]?.name ?? "a prize";
  if (!progress) return `Buy a raffle slot for a chance to win ${head}`;
  if (progress.earned === 0) return `Add ${money(progress.toNext)} more for a chance to win ${head}`;
  return `You earned ${progress.earned} raffle ${entries(progress.earned)}. Add ${money(progress.toNext)} more for another`;
}

/** "2 entries in Raffle Promo. They count once your order is confirmed." */
export function quoteEntriesText(title: string, q: { earned: number; bought: number }): string | null {
  const n = Math.max(0, q.earned) + Math.max(0, q.bought);
  if (n === 0) return null;
  return `${n} ${entries(n)} in ${title}. They count once your order is confirmed.`;
}

/** The raffle sheet's "How to join" list. */
export function howToJoin(r: Pick<ShopRaffle, "ticketEvery" | "slotPrice" | "slotSales">, money: (n: number) => string): string[] {
  const out: string[] = [];
  if (r.ticketEvery > 0) out.push(`1 entry for every ${money(r.ticketEvery)} you spend in one order.`);
  if (r.slotSales !== "off" && r.slotPrice > 0) {
    const extra = r.slotSales === "with_order" ? " Add slots in your cart with any order." : "";
    out.push(`Buy extra raffle slots for ${money(r.slotPrice)} each.${extra}`);
  }
  // "Your entries count once confirmed" lives in the raffle rules now.
  return out;
}

// ── slot cap + rules (ShopRaffle.totalSlots / slotsLeft / rulesList) ──────────

/** Rules for servers that predate `rulesList` (or send none). */
export const FALLBACK_RAFFLE_RULES: readonly string[] = [
  "Your entries count once the store confirms your order. A cancelled order loses its entries.",
  "Winners are drawn at random from confirmed entries and announced by the store.",
  "Once the raffle is drawn, we will contact you through the email and contact number on your order to let you know if you won or not.",
];

/** The rules a shopper ticks before buying slots: the server's, else the fallback. */
export function raffleRulesFor(r: Pick<ShopRaffle, "rulesList">): string[] {
  const own = (r.rulesList ?? []).map((l) => (typeof l === "string" ? l.trim() : "")).filter(Boolean);
  return own.length > 0 ? own : [...FALLBACK_RAFFLE_RULES];
}

export type SlotAvailability = { total: number; left: number };

/** The slot cap, or null with no limit (and on servers that omit the fields). */
export function slotAvailability(r: Pick<ShopRaffle, "totalSlots" | "slotsLeft">): SlotAvailability | null {
  const total = Math.floor(Number(r.totalSlots ?? 0));
  if (!Number.isFinite(total) || total <= 0) return null;
  if (typeof r.slotsLeft !== "number" || !Number.isFinite(r.slotsLeft)) return null;
  return { total, left: Math.max(0, Math.min(total, Math.floor(r.slotsLeft))) };
}

/** The slot stepper's max: 20 per order, never past the slots still open. */
export function maxSlotsFor(r: Pick<ShopRaffle, "totalSlots" | "slotsLeft">): number {
  const av = slotAvailability(r);
  return av ? Math.min(RAFFLE_MAX_SLOTS, av.left) : RAFFLE_MAX_SLOTS;
}

/** Every slot is taken (only ever true for a capped raffle). */
export function slotsSoldOut(r: Pick<ShopRaffle, "totalSlots" | "slotsLeft">): boolean {
  return slotAvailability(r)?.left === 0;
}

const count = (n: number) => n.toLocaleString("en-PH");

export type SlotsMeter = { headline: string; status: string; taken: number; fraction: number };

/** "Only 250 slots available" / "183 slots left" + the fill (taken / total). */
export function slotsMeter(av: SlotAvailability): SlotsMeter {
  const taken = Math.max(0, av.total - av.left);
  return {
    headline: `Only ${count(av.total)} slots available`,
    status: av.left === 0 ? "All slots are taken" : `${count(av.left)} ${av.left === 1 ? "slot" : "slots"} left`,
    taken,
    fraction: av.total > 0 ? Math.min(1, taken / av.total) : 0,
  };
}

/** The saved slots are more than are left: the warning and its fix button. */
export function slotsOverText(max: number): { message: string; action: string } {
  if (max <= 0) return { message: "All raffle slots are taken.", action: "Remove slots" };
  return { message: `Only ${max} raffle ${max === 1 ? "slot is" : "slots are"} left.`, action: `Change to ${max}` };
}

/** The quote's product spend (slot lines excluded): the earned-ticket base. */
export function productSpend(items: readonly ShopOrderItem[]): number {
  return items.reduce((sum, i) => (isSlotItem(i) ? sum : sum + i.price * i.qty), 0);
}

export function isSlotItem(i: Pick<ShopOrderItem, "name" | "productId">): boolean {
  return !i.productId && i.name === RAFFLE_SLOT_NAME;
}

/** A stored slot count (AsyncStorage cart blob) → a valid count. */
export function parseStoredSlots(raw: string | null): number {
  if (!raw) return 0;
  try {
    const data = JSON.parse(raw) as { raffleSlots?: unknown } | null;
    return data && typeof data === "object" && !Array.isArray(data) ? clampSlots(data.raffleSlots) : 0;
  } catch {
    return 0;
  }
}
