import "server-only";

// Customer referrals: the database half (see lib/storefront/referrals.ts for
// the rules). Three jobs:
//   • resolveRewardCode: is a code typed at checkout a referral code, a reward
//     voucher or STORE-CREDIT, and what does it take off? Used by the checkout's
//     Apply button and, authoritatively, by order placement.
//   • claimRewardInTx: inside the order's own transaction, record the referral
//     / redeem the voucher / spend the credit, so a reward can never be used by
//     two orders and an order that used one always records it.
// Settlement (issuing rewards, voiding them, giving back what a cancelled
// order spent) lives in referrals-ledger.server.ts.

import { Prisma } from "@prisma/client";

import { withTenant, type TenantTx } from "@/lib/db/tenant-client";
import { hasFeature } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { isDemoMode } from "@/lib/demo/fixtures";
import { getTenantContext } from "@/lib/tenant/context";
import { promoCodeError, promoDiscountAmount } from "@/lib/storefront/promo";
import {
  cleanRewardCode,
  contactAddress,
  contactEmail,
  contactPhone,
  creditBalance,
  isStoreCreditCode,
  isVoucherCode,
  isReferralCodeShape,
  normalizeReferralProgram,
  referralFriendPromo,
  referralProgramLive,
  rewardLabel,
  sameContact,
  storeCreditPromo,
  voucherPromo,
  type ReferralProgram,
  type RewardCodeKind,
} from "@/lib/storefront/referrals";
import type { PromoCode } from "@/storefront/types";

export type RewardBuyer = {
  /** The signed-in account placing the order, if any. */
  accountId: string | null;
  email: string;
  phone: string;
  name: string;
  /** Street address + barangay + city; "" when not known yet (the Apply button). */
  address: string;
};

/**
 * "preview" is the checkout's Apply button: it must not become a way to ask
 * "has this email or phone ordered here before?", so it checks only what the
 * signed-in session proves (the account itself). "place" is order placement,
 * which applies every rule against the details actually on the order.
 */
export type RewardCheckMode = "preview" | "place";

export type RewardHold =
  | {
      kind: "referral";
      referrerId: string;
      code: string;
      friendName: string;
      discountAmount: number;
      rewardKind: "voucher" | "credit";
      rewardAmount: number;
      /** Re-checked under a lock in claimRewardInTx (first order only). */
      buyer: RewardBuyer;
    }
  | { kind: "voucher"; rewardId: string }
  | { kind: "credit"; customerId: string; amount: number };

export type RewardResolution =
  | {
      ok: true;
      kind: RewardCodeKind;
      /** PromoCode-shaped, so the checkout re-validates it like any code. */
      promo: PromoCode;
      discount: { code: string; label: string; amount: number };
      hold: RewardHold;
    }
  | { ok: false; error: string };

/** Thrown inside the order transaction; its message is shown to the buyer. */
export class RewardClaimError extends Error {}

export async function referralsEntitled(tenantId: string): Promise<boolean> {
  return !isDemoMode() && (await hasFeature(tenantId, FEATURES.STORE_REFERRALS));
}

export async function readReferralProgram(tenantId: string): Promise<ReferralProgram> {
  const { branding } = await getTenantContext(tenantId);
  const config = (branding?.config ?? {}) as Record<string, unknown>;
  return normalizeReferralProgram(config.referralProgram);
}

/** Serialize writers on one customer's ledger (credit spends, clawbacks). */
export async function lockCustomer(db: TenantTx, tenantId: string, customerId: string): Promise<void> {
  await db.$queryRaw`SELECT id FROM storefront_customers WHERE id = ${customerId} AND "tenantId" = ${tenantId} FOR UPDATE`;
}

export async function balanceOf(db: TenantTx, customerId: string): Promise<number> {
  const lines = await db.customerReward.findMany({
    where: { customerId, kind: "credit", voidedAt: null },
    select: { kind: true, amount: true, voidedAt: true },
  });
  return creditBalance(lines);
}

/** Has this buyer already ordered here (any live, non-cancelled order)?
 *  `exceptOrderId` leaves out the order being placed. */
async function hasPriorOrder(
  db: TenantTx,
  tenantId: string,
  buyer: RewardBuyer,
  exceptOrderId = "",
): Promise<boolean> {
  const email = contactEmail(buyer.email);
  const phone = contactPhone(buyer.phone);
  const account = buyer.accountId ?? "";
  const rows = await db.$queryRaw<Array<{ one: number }>>`
    SELECT 1 AS one FROM storefront_orders
    WHERE "tenantId" = ${tenantId}
      AND "deletedAt" IS NULL
      AND status <> 'cancelled'
      AND id <> ${exceptOrderId}
      AND (
        (${email} <> '' AND lower(trim(customer->>'email')) = ${email})
        OR (${phone} <> '' AND right(regexp_replace(coalesce(customer->>'phone', ''), '\\D', '', 'g'), 10) = ${phone})
        OR (${account} <> '' AND "customerAccountId" = ${account})
      )
    LIMIT 1`;
  return rows.length > 0;
}

function applied(
  kind: RewardCodeKind,
  promo: PromoCode,
  subtotal: number,
  currency: string,
  hold: (amount: number) => RewardHold,
): RewardResolution {
  const err = promoCodeError(promo, subtotal, currency);
  if (err) return { ok: false, error: err };
  const amount = promoDiscountAmount(promo, subtotal);
  return {
    ok: true,
    kind,
    promo,
    discount: { code: promo.code, label: rewardLabel(kind, promo.code), amount },
    hold: hold(amount),
  };
}

type Referrer = { id: string; email: string; phone: string };

const OWN_CODE = "You can't use your own referral code.";
const FIRST_ORDER_ONLY = "Referral codes are for a customer's first order only.";

/** Has the referrer already shipped an order to this address? (Their own code
 *  under a second email and phone still lands at their own door.) */
async function referrerShipsTo(db: TenantTx, tenantId: string, referrer: Referrer, address: string): Promise<boolean> {
  const addr = contactAddress(address);
  if (!addr) return false;
  const email = contactEmail(referrer.email);
  const phone = contactPhone(referrer.phone);
  const rows = await db.$queryRaw<Array<{ one: number }>>`
    SELECT 1 AS one FROM storefront_orders
    WHERE "tenantId" = ${tenantId}
      AND status <> 'cancelled'
      AND regexp_replace(
            lower(concat_ws(' ', shipping->>'address', shipping->>'barangay', shipping->>'city')),
            '[^a-z0-9]', '', 'g'
          ) = ${addr}
      AND (
        "customerAccountId" = ${referrer.id}
        OR (${email} <> '' AND lower(trim(customer->>'email')) = ${email})
        OR (${phone} <> '' AND right(regexp_replace(coalesce(customer->>'phone', ''), '\\D', '', 'g'), 10) = ${phone})
      )
    LIMIT 1`;
  return rows.length > 0;
}

/**
 * Why this buyer may not use this referrer's code, or null if they may. In
 * "preview" only the signed-in account is checked (see RewardCheckMode).
 */
async function referralRefusal(
  db: TenantTx,
  tenantId: string,
  referrer: Referrer,
  buyer: RewardBuyer,
  mode: RewardCheckMode,
): Promise<string | null> {
  if (buyer.accountId === referrer.id) return OWN_CODE;
  const checked: RewardBuyer =
    mode === "place" ? buyer : { accountId: buyer.accountId, email: "", phone: "", name: "", address: "" };
  if (mode === "place" && sameContact(buyer, referrer)) return OWN_CODE;
  if (mode === "place" && (await referrerShipsTo(db, tenantId, referrer, buyer.address))) return OWN_CODE;
  if ((checked.accountId || checked.email || checked.phone) && (await hasPriorOrder(db, tenantId, checked))) {
    return FIRST_ORDER_ONLY;
  }
  return null;
}

/**
 * Resolve a checkout code that is NOT one of the store's promo codes. Returns
 * null when it isn't a reward code at all (the caller then says "not valid"),
 * so a store without the feature behaves exactly as before.
 */
export async function resolveRewardCode(
  tenantId: string,
  input: {
    code: string;
    subtotal: number;
    currency?: string;
    international?: boolean;
    buyer: RewardBuyer;
    mode: RewardCheckMode;
  },
): Promise<RewardResolution | null> {
  const code = cleanRewardCode(input.code);
  if (!code || !(await referralsEntitled(tenantId))) return null;
  const credit = isStoreCreditCode(code);
  const voucher = isVoucherCode(code);
  if (!credit && !voucher && !isReferralCodeShape(code)) return null;
  if (input.international) {
    return { ok: false, error: "Referral codes and rewards work on local orders only." };
  }
  const { subtotal, buyer } = input;
  const currency = input.currency ?? "";

  if (credit) {
    if (!buyer.accountId) return { ok: false, error: "Sign in to use your store credit." };
    const balance = await withTenant(tenantId, (db) => balanceOf(db, buyer.accountId as string));
    if (balance <= 0) return { ok: false, error: "You don't have any store credit yet." };
    const customerId = buyer.accountId;
    return applied("credit", storeCreditPromo(balance), subtotal, currency, (amount) => ({
      kind: "credit",
      customerId,
      amount,
    }));
  }

  if (voucher) {
    if (!buyer.accountId) return { ok: false, error: "Sign in to use your reward voucher." };
    const row = await withTenant(tenantId, (db) =>
      db.customerReward.findFirst({ where: { code, kind: "voucher", voidedAt: null } }),
    );
    if (!row || row.customerId !== buyer.accountId) {
      return { ok: false, error: "That voucher isn't on your account." };
    }
    if (row.usedOrderId) return { ok: false, error: "That voucher was already used." };
    const program = await readReferralProgram(tenantId);
    return applied("voucher", voucherPromo(code, row.amount, program.voucherMinPurchase), subtotal, currency, () => ({
      kind: "voucher",
      rewardId: row.id,
    }));
  }

  const program = await readReferralProgram(tenantId);
  if (!referralProgramLive(program)) return null;
  return withTenant(tenantId, async (db): Promise<RewardResolution | null> => {
    const referrer = await db.storefrontCustomer.findFirst({
      where: { referralCode: code, status: "active" },
      select: { id: true, email: true, phone: true },
    });
    if (!referrer) return null;
    const refusal = await referralRefusal(db, tenantId, referrer, buyer, input.mode);
    if (refusal) return { ok: false, error: refusal };
    return applied("referral", referralFriendPromo(program, code), subtotal, currency, (amount) => ({
      kind: "referral",
      referrerId: referrer.id,
      code,
      friendName: buyer.name.slice(0, 120),
      discountAmount: amount,
      rewardKind: program.rewardKind,
      rewardAmount: program.rewardAmount,
      buyer,
    }));
  });
}

/**
 * Record the hold against the new order, INSIDE the order's transaction.
 * Throws RewardClaimError when the reward was used up in the meantime, which
 * rolls the order back so the buyer never pays a total they weren't shown.
 */
export async function claimRewardInTx(
  db: TenantTx,
  tenantId: string,
  hold: RewardHold,
  orderId: string,
): Promise<void> {
  const now = new Date();
  if (hold.kind === "referral") {
    // Two first orders from the same buyer at once must not both get the
    // friend discount: serialize on EVERY contact key hasPriorOrder matches on
    // (sorted, so two orders never wait on each other's locks), then re-check.
    const keys = [contactEmail(hold.buyer.email), contactPhone(hold.buyer.phone), hold.buyer.accountId ?? ""]
      .filter(Boolean)
      .sort();
    for (const key of keys.length ? keys : [orderId]) {
      await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`referral:${tenantId}:${key}`}))::text AS locked`;
    }
    if (await hasPriorOrder(db, tenantId, hold.buyer, orderId)) {
      throw new RewardClaimError(`${FIRST_ORDER_ONLY} Please remove the code and try again.`);
    }
    const referrer = await db.storefrontCustomer.findFirst({
      where: { id: hold.referrerId, status: "active" },
      select: { id: true },
    });
    if (!referrer) {
      throw new RewardClaimError("That referral code is no longer active. Please remove it and try again.");
    }
    await db.storefrontReferral.create({
      data: {
        tenantId,
        referrerId: hold.referrerId,
        orderId,
        code: hold.code,
        friendName: hold.friendName,
        discountAmount: hold.discountAmount,
        rewardKind: hold.rewardKind,
        rewardAmount: hold.rewardAmount,
      },
    });
    return;
  }
  if (hold.kind === "voucher") {
    const used = await db.customerReward.updateMany({
      where: { id: hold.rewardId, usedOrderId: null, voidedAt: null },
      data: { usedOrderId: orderId, usedAt: now },
    });
    if (used.count === 0) {
      throw new RewardClaimError("That voucher was just used on another order. Please review your total and try again.");
    }
    return;
  }
  // Store credit: lock the customer row so two checkouts can't both spend it.
  await lockCustomer(db, tenantId, hold.customerId);
  if ((await balanceOf(db, hold.customerId)) < hold.amount) {
    throw new RewardClaimError("Your store credit changed. Please review your total and try again.");
  }
  await db.customerReward.create({
    data: {
      tenantId,
      customerId: hold.customerId,
      kind: "credit",
      amount: -hold.amount,
      source: "checkout",
      usedOrderId: orderId,
      usedAt: now,
    },
  });
}
