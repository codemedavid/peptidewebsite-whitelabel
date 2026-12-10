"use server";

// Customer referrals: the shopper half (My Account share card, the checkout's
// reward codes) and the store-admin half (program settings, referrals, credit).
//
// Every action re-checks FEATURES.STORE_REFERRALS server-side; the tenant comes
// from the request host and the shopper from the httpOnly session, never from
// input. Rules live in lib/storefront/referrals(.server).ts.

import { getTenantIdOrNull, getTenantSlug } from "@/lib/tenant/headers";
import { withTenant } from "@/lib/db/tenant-client";
import { getSignedInCustomer } from "@/lib/auth/customer-session";
import { requireStaffPermission, requireStoreOwner } from "@/lib/auth/staff-guard";
import { patchBrandingConfig } from "@/lib/tenant/branding-config-write";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { rateLimit, clientIp } from "@/lib/security/rate-limit";
import { getTenantContext } from "@/lib/tenant/context";
import { hasFeature } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import {
  creditBalance,
  normalizeReferralProgram,
  referralProgramLive,
  referralProgramProblem,
  type ReferralProgram,
} from "@/lib/storefront/referrals";
import { readReferralProgram, referralsEntitled, resolveRewardCode } from "@/lib/storefront/referrals.server";
import {
  myReferralSummary,
  settleReferrals,
  type MyReferralSummary,
} from "@/lib/storefront/referrals-ledger.server";
import type { PromoCode } from "@/storefront/types";

type Fail = { error: string };
const UNAVAILABLE = "Referrals aren't available on this store.";
const NOT_ADMIN = "Not signed in to the store admin.";
const MAX_CREDIT_ADJUST = 1_000_000;

async function shopperTenant(): Promise<string | null> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return null;
  return (await referralsEntitled(tenantId)) ? tenantId : null;
}

// ── Shopper ──────────────────────────────────────────────────────────────────

export type MyReferralResult =
  | { ok: true; live: boolean; program: ReferralProgram; summary: MyReferralSummary }
  | Fail;

/** The signed-in shopper's code, share stats and rewards. */
export async function getMyReferralAction(): Promise<MyReferralResult> {
  const tenantId = await shopperTenant();
  if (!tenantId) return { error: UNAVAILABLE };
  const me = await getSignedInCustomer(tenantId);
  if (!me) return { error: "Please sign in." };
  try {
    const program = await readReferralProgram(tenantId);
    const summary = await myReferralSummary(tenantId, me.id);
    return { ok: true, live: referralProgramLive(program), program, summary };
  } catch (e) {
    console.error("[referrals] my referral failed", e);
    return { error: "Couldn't load your referral details. Please try again." };
  }
}

export type CheckRewardCodeResult =
  | { ok: true; promo: PromoCode; label: string; kind: "referral" | "voucher" | "credit" }
  | Fail;

/**
 * The checkout's Apply button for a code that isn't a store promo code.
 * Display only: placement re-resolves the same code with the same rules.
 * Rate-limited, because a referral code names a real customer.
 */
export async function checkRewardCodeAction(input: unknown): Promise<CheckRewardCodeResult> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { error: "That code isn't valid." };
  const limit = rateLimit(`reward-code:${tenantId}:${await clientIp()}`, 20, 10 * 60_000);
  if (!limit.ok) return { error: "Too many tries. Please wait a few minutes." };
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  try {
    const me = await getSignedInCustomer(tenantId).catch(() => null);
    const res = await resolveRewardCode(tenantId, {
      code: str(o.code, 32),
      subtotal: Math.max(0, Number(o.subtotal) || 0),
      currency: str(o.currency, 8),
      international: o.market === "international",
      // Preview: only the signed-in account is checked, so this can't be used
      // to ask whether some email or phone has ordered here (placement checks
      // the real order details).
      mode: "preview",
      buyer: { accountId: me?.id ?? null, email: str(o.email, 200), phone: str(o.phone, 40), name: str(o.name, 120), address: "" },
    });
    if (!res) return { error: "That code isn't valid." };
    if (!res.ok) return res;
    return { ok: true, promo: res.promo, label: res.discount.label, kind: res.kind };
  } catch (e) {
    console.error("[referrals] check code failed", e);
    return { error: "Couldn't check that code. Please try again." };
  }
}

export type CheckoutRewards = { creditBalance: number; vouchers: { code: string; amount: number }[] };

/** One-tap rewards for the checkout (signed-in shoppers only). */
export async function getMyCheckoutRewardsAction(): Promise<CheckoutRewards | null> {
  const tenantId = await shopperTenant();
  if (!tenantId) return null;
  const me = await getSignedInCustomer(tenantId).catch(() => null);
  if (!me) return null;
  try {
    const rows = await withTenant(tenantId, (db) =>
      db.customerReward.findMany({ where: { customerId: me.id, voidedAt: null }, orderBy: { createdAt: "asc" } }),
    );
    return {
      creditBalance: creditBalance(rows),
      vouchers: rows
        .filter((r) => r.kind === "voucher" && !r.usedOrderId && r.code)
        .map((r) => ({ code: r.code as string, amount: r.amount })),
    };
  } catch {
    return null;
  }
}

// ── Store admin ──────────────────────────────────────────────────────────────

async function adminTenant(): Promise<string | null> {
  const ctx = await requireStaffPermission("referrals");
  if (!ctx) return null;
  return (await referralsEntitled(ctx.tenantId)) ? ctx.tenantId : null;
}

export type AdminReferralRow = {
  id: string;
  referrerId: string;
  referrerName: string;
  friendName: string;
  orderNumber: string;
  code: string;
  discountAmount: number;
  status: "pending" | "rewarded" | "void";
  rewardKind: "voucher" | "credit";
  rewardAmount: number;
  createdAt: string;
};

export type AdminRewardHolder = {
  customerId: string;
  name: string;
  email: string;
  creditBalance: number;
  openVouchers: { id: string; code: string; amount: number }[];
};

export type ReferralAdminData = {
  program: ReferralProgram;
  accountsEnabled: boolean;
  referrals: AdminReferralRow[];
  holders: AdminRewardHolder[];
  customers: { id: string; name: string; email: string }[];
  totals: { referrals: number; pending: number; rewarded: number; friendDiscounts: number; rewardsIssued: number; outstandingCredit: number };
};

type RewardLine = { id: string; customerId: string; kind: string; amount: number; code: string | null; usedOrderId: string | null; voidedAt: Date | null };
type Person = { id: string; name: string; email: string };

function rewardHolders(rewards: RewardLine[], people: Map<string, Person>): AdminRewardHolder[] {
  const byCustomer = new Map<string, RewardLine[]>();
  for (const r of rewards) byCustomer.set(r.customerId, [...(byCustomer.get(r.customerId) ?? []), r]);
  return [...byCustomer.entries()]
    .map(([customerId, lines]) => ({
      customerId,
      name: people.get(customerId)?.name ?? "Former customer",
      email: people.get(customerId)?.email ?? "",
      creditBalance: creditBalance(lines),
      openVouchers: lines
        .filter((l) => l.kind === "voucher" && !l.usedOrderId && l.code)
        .map((l) => ({ id: l.id, code: l.code as string, amount: l.amount })),
    }))
    .filter((h) => h.creditBalance > 0 || h.openVouchers.length > 0)
    .sort((a, b) => b.creditBalance - a.creditBalance);
}

function referralTotals(rows: AdminReferralRow[], holders: AdminRewardHolder[]): ReferralAdminData["totals"] {
  const live = rows.filter((r) => r.status !== "void");
  const rewarded = rows.filter((r) => r.status === "rewarded");
  return {
    referrals: live.length,
    pending: rows.filter((r) => r.status === "pending").length,
    rewarded: rewarded.length,
    friendDiscounts: live.reduce((s, r) => s + r.discountAmount, 0),
    rewardsIssued: rewarded.reduce((s, r) => s + r.rewardAmount, 0),
    outstandingCredit: holders.reduce((s, h) => s + h.creditBalance, 0),
  };
}

/**
 * Store-admin view of the program. Staff with the "referrals" permission see
 * the names behind referrals and rewards only; the full customer list (for the
 * owner-only credit adjuster) goes to the owner alone.
 */
export async function getReferralAdminAction(): Promise<{ ok: true; data: ReferralAdminData } | Fail> {
  const ctx = await requireStaffPermission("referrals");
  if (!ctx || !(await referralsEntitled(ctx.tenantId))) return { error: NOT_ADMIN };
  const tenantId = ctx.tenantId;
  const isOwner = ctx.actor.kind === "owner";
  try {
    await settleReferrals(tenantId, { throttle: true });
    const program = await readReferralProgram(tenantId);
    const accountsEnabled = await hasFeature(tenantId, FEATURES.STORE_CUSTOMER_ACCOUNTS);
    const data = await withTenant(tenantId, async (db) => {
      const refs = await db.storefrontReferral.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
      const rewards = await db.customerReward.findMany({ where: { voidedAt: null }, take: 5000 });
      const ids = [...new Set([...refs.map((r) => r.referrerId), ...rewards.map((r) => r.customerId)])];
      const named = await db.storefrontCustomer.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true },
      });
      const customers = isOwner
        ? await db.storefrontCustomer.findMany({
            where: { status: "active" },
            select: { id: true, name: true, email: true },
            orderBy: { name: "asc" },
            take: 2000,
          })
        : [];
      // trash-exempt: the list names referrals of trashed orders too.
      const orders = await db.storefrontOrder.findMany({
        where: { id: { in: refs.map((r) => r.orderId) } },
        select: { id: true, orderNumber: true },
      });
      return { refs, rewards, named, customers, orders };
    });
    const orderNo = new Map(data.orders.map((o) => [o.id, o.orderNumber]));
    const people = new Map<string, Person>(data.named.map((c) => [c.id, c]));
    const holders = rewardHolders(data.rewards, people);
    const rows: AdminReferralRow[] = data.refs.map((r) => ({
      id: r.id,
      referrerId: r.referrerId,
      referrerName: people.get(r.referrerId)?.name ?? "Former customer",
      friendName: r.friendName,
      orderNumber: orderNo.get(r.orderId) ?? "",
      code: r.code,
      discountAmount: r.discountAmount,
      status: r.status === "rewarded" ? "rewarded" : r.status === "void" ? "void" : "pending",
      rewardKind: r.rewardKind === "credit" ? "credit" : "voucher",
      rewardAmount: r.rewardAmount,
      createdAt: r.createdAt.toISOString(),
    }));
    return {
      ok: true,
      data: { program, accountsEnabled, referrals: rows, holders, customers: data.customers, totals: referralTotals(rows, holders) },
    };
  } catch (e) {
    console.error("[referrals] admin load failed", e);
    return { error: "Couldn't load referrals." };
  }
}

export async function saveReferralProgramAction(input: unknown): Promise<{ ok: true; program: ReferralProgram } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  const program = normalizeReferralProgram(input);
  const problem = referralProgramProblem(program);
  if (program.enabled && problem) return { error: problem };
  try {
    const slug = await getTenantSlug();
    await patchBrandingConfig(tenantId, { referralProgram: program });
    revalidateTenant(tenantId, slug);
    return { ok: true, program };
  } catch (e) {
    console.error("[referrals] save program failed", e);
    return { error: "Couldn't save the referral program." };
  }
}

/** Add (positive) or remove (negative) store credit by hand, with a note. */
export async function adjustStoreCreditAction(input: unknown): Promise<{ ok: true } | Fail> {
  // Owner only: credit is money, so staff with the Referrals module can see
  // balances but can't mint or remove credit.
  const ownerTenant = await requireStoreOwner();
  const tenantId = ownerTenant && (await referralsEntitled(ownerTenant)) ? ownerTenant : null;
  if (!tenantId) return { error: "Only the store owner can change store credit." };
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const customerId = String(o.customerId ?? "").slice(0, 64);
  const amount = Math.round(Number(o.amount) || 0);
  const note = String(o.note ?? "").trim().slice(0, 200);
  if (!customerId) return { error: "Pick a customer." };
  if (!amount || Math.abs(amount) > MAX_CREDIT_ADJUST) return { error: "Enter an amount to add or remove." };
  try {
    return await withTenant(tenantId, async (db) => {
      const customer = await db.storefrontCustomer.findFirst({ where: { id: customerId }, select: { id: true } });
      if (!customer) return { error: "That customer wasn't found." };
      await db.$queryRaw`SELECT id FROM storefront_customers WHERE id = ${customerId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      if (amount < 0) {
        const lines = await db.customerReward.findMany({ where: { customerId, kind: "credit", voidedAt: null } });
        if (creditBalance(lines) + amount < 0) return { error: "That would take their credit below zero." };
      }
      await db.customerReward.create({
        data: { tenantId, customerId, kind: "credit", amount, source: "owner", note: note || "Adjusted by the store" },
      });
      return { ok: true as const };
    });
  } catch (e) {
    console.error("[referrals] adjust credit failed", e);
    return { error: "Couldn't update their credit." };
  }
}

/** Cancel an unused reward voucher. */
export async function voidRewardVoucherAction(id: unknown): Promise<{ ok: true } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  try {
    const done = await withTenant(tenantId, (db) =>
      db.customerReward.updateMany({
        where: { id: String(id ?? "").slice(0, 64), kind: "voucher", usedOrderId: null, voidedAt: null },
        data: { voidedAt: new Date(), note: "Cancelled by the store" },
      }),
    );
    return done.count ? { ok: true } : { error: "That voucher was already used or removed." };
  } catch (e) {
    console.error("[referrals] void voucher failed", e);
    return { error: "Couldn't remove the voucher." };
  }
}

/** The store's name + currency for the share card. */
export async function getReferralShareContextAction(): Promise<{ storeName: string; currency: string } | null> {
  const tenantId = await shopperTenant();
  if (!tenantId) return null;
  const { branding } = await getTenantContext(tenantId);
  const config = (branding?.config ?? {}) as Record<string, unknown>;
  return { storeName: String(config.name ?? ""), currency: String(config.currency ?? "") };
}
