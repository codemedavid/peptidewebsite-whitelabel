import "server-only";

// Customer referrals: the ledger over time (see referrals.server.ts for the
// checkout half). Four jobs:
//   • settleReferrals: issue the referrer's reward once the friend's order
//     reaches the owner's trigger status; void a referral whose order was
//     cancelled or deleted for good; take back an unspent reward whose order
//     died after it was issued; give back what a dead order spent.
//   • reinstateOrderRewardsInTx: an owner re-opens a cancelled order, so it
//     takes back the voucher / credit it used (or refuses the re-open).
//   • ensureReferralCode / myReferralSummary: the shopper's own view.
//
// "Dead" means cancelled, or purged (the row is gone). A TRASHED order is not
// dead: the trash is an undo, so nothing here touches it until it is restored
// or purged.
//
// Every pass is bounded (small batches, one short transaction per item or one
// set-based statement), so it never approaches the per-transaction budget,
// and settleReferrals never throws.

import { Prisma } from "@prisma/client";

import { withTenant, type TenantTx } from "@/lib/db/tenant-client";
import {
  isStoreCreditCode,
  isVoucherCode,
  mintReferralCode,
  mintVoucherCode,
  referralDueStatuses,
  referralRewardDue,
  type ReferralProgram,
} from "@/lib/storefront/referrals";
import {
  balanceOf,
  lockCustomer,
  readReferralProgram,
  referralsEntitled,
  RewardClaimError,
} from "@/lib/storefront/referrals.server";

/** Referrals settled per pass; one short transaction each. */
const SETTLE_BATCH = 20;
/** How far back a reward issued for a since-cancelled order is taken back. */
const CLAWBACK_DAYS = 90;
/** How far back a cancelled order's spent voucher / credit is given back. */
const RELEASE_DAYS = 180;
/** Reads (My Account, the app, the admin) settle at most this often per store;
 *  status changes always settle. */
const READ_SETTLE_EVERY_MS = 30_000;
const DAY_MS = 86_400_000;

const lastReadSettle = new Map<string, number>();

type PendingRef = {
  id: string;
  orderId: string;
  referrerId: string;
  rewardKind: string;
  rewardAmount: number;
  orderStatus: string | null;
};

// ── Settlement ───────────────────────────────────────────────────────────────

async function issueReward(tenantId: string, ref: PendingRef, trigger: ReferralProgram["rewardOn"]): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await withTenant(tenantId, async (db) => {
        // Re-read the order inside this transaction: a cancel that landed
        // after the batch read must not still earn the reward.
        const order = await db.storefrontOrder.findFirst({
          // trash-exempt: a trashed order must not earn a reward (yet).
          where: { id: ref.orderId },
          select: { status: true, deletedAt: true },
        });
        if (!order || order.deletedAt || !referralRewardDue(order.status, trigger)) return;
        // The status flip is the idempotency gate: only one caller wins it.
        const won = await db.storefrontReferral.updateMany({
          where: { id: ref.id, status: "pending" },
          data: { status: "rewarded", settledAt: new Date() },
        });
        if (won.count === 0) return;
        const voucher = ref.rewardKind !== "credit";
        const reward = await db.customerReward.create({
          data: {
            tenantId,
            customerId: ref.referrerId,
            kind: voucher ? "voucher" : "credit",
            amount: ref.rewardAmount,
            code: voucher ? mintVoucherCode() : null,
            source: "referral",
            referralId: ref.id,
          },
        });
        await db.storefrontReferral.updateMany({ where: { id: ref.id }, data: { rewardId: reward.id } });
      });
      return;
    } catch (e) {
      // A voucher-code collision rolls the whole flip back; mint again.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
}

/** Pending referrals that need action now (order due, cancelled or purged),
 *  oldest first, so a long queue of not-yet-confirmed orders can't hide them. */
async function actionablePending(tenantId: string, program: ReferralProgram): Promise<PendingRef[]> {
  const statuses = [...referralDueStatuses(program.rewardOn), "cancelled"];
  return withTenant(tenantId, (db) =>
    db.$queryRaw<PendingRef[]>`
      SELECT r.id, r."orderId", r."referrerId", r."rewardKind", r."rewardAmount", o.status AS "orderStatus"
      FROM storefront_referrals r
      LEFT JOIN storefront_orders o ON o.id = r."orderId" AND o."tenantId" = r."tenantId"
      WHERE r."tenantId" = ${tenantId}
        AND r.status = 'pending'
        AND (o.id IS NULL OR (o."deletedAt" IS NULL AND o.status IN (${Prisma.join(statuses)})))
      ORDER BY r."createdAt"
      LIMIT ${SETTLE_BATCH}`,
  );
}

async function settlePending(tenantId: string, program: ReferralProgram): Promise<void> {
  for (const ref of await actionablePending(tenantId, program)) {
    if (ref.orderStatus === null || ref.orderStatus === "cancelled") {
      await withTenant(tenantId, (db) =>
        db.storefrontReferral.updateMany({
          where: { id: ref.id, status: "pending" },
          data: { status: "void", settledAt: new Date() },
        }),
      );
    } else {
      await issueReward(tenantId, ref, program.rewardOn);
    }
  }
}

/**
 * Issue due rewards, void dead referrals, take back unspent rewards whose
 * order died, and give back what dead orders spent. Idempotent and safe to
 * call from anywhere. `throttle` (reads) skips it if this store settled in the
 * last few seconds. Never throws: a settlement hiccup must not fail the action
 * that triggered it, and the next call picks up where this one stopped.
 */
export async function settleReferrals(tenantId: string, opts: { throttle?: boolean } = {}): Promise<void> {
  try {
    if (!(await referralsEntitled(tenantId))) return;
    if (opts.throttle) {
      const last = lastReadSettle.get(tenantId) ?? 0;
      if (Date.now() - last < READ_SETTLE_EVERY_MS) return;
      lastReadSettle.set(tenantId, Date.now());
    }
    const program = await readReferralProgram(tenantId);
    await settlePending(tenantId, program);
    await clawBackDeadRewards(tenantId);
    await releaseDeadSpends(tenantId);
  } catch (e) {
    console.error("[referrals] settle failed", e);
  }
}

type IssuedRef = { id: string; orderId: string; referrerId: string; rewardId: string | null };

/** Take back one issued reward whose friend's order died. Runs in its own
 *  short transaction, re-checking everything under the referrer's lock. */
async function clawBackOne(tenantId: string, ref: IssuedRef): Promise<void> {
  await withTenant(tenantId, async (db) => {
    await lockCustomer(db, tenantId, ref.referrerId);
    const order = await db.storefrontOrder.findFirst({
      // trash-exempt: only cancelled or purged counts, checked below.
      where: { id: ref.orderId },
      select: { status: true },
    });
    if (order && order.status !== "cancelled") return; // re-opened meanwhile
    const reward = ref.rewardId
      ? await db.customerReward.findFirst({ where: { id: ref.rewardId, voidedAt: null } })
      : null;
    const note = "Friend's order was cancelled";
    if (reward?.kind === "voucher") {
      await db.customerReward.updateMany({
        where: { id: reward.id, usedOrderId: null, voidedAt: null },
        data: { voidedAt: new Date(), note },
      });
    } else if (reward?.kind === "credit" && (await balanceOf(db, ref.referrerId)) >= reward.amount) {
      await db.customerReward.updateMany({ where: { id: reward.id, voidedAt: null }, data: { voidedAt: new Date(), note } });
    }
    // A reward already spent stays spent; the owner sees the void referral
    // and can adjust credit by hand.
    await db.storefrontReferral.updateMany({
      where: { id: ref.id, status: "rewarded" },
      data: { status: "void", settledAt: new Date() },
    });
  });
}

async function clawBackDeadRewards(tenantId: string): Promise<void> {
  const since = new Date(Date.now() - CLAWBACK_DAYS * DAY_MS);
  const dead = await withTenant(tenantId, (db) =>
    db.$queryRaw<IssuedRef[]>`
      SELECT r.id, r."orderId", r."referrerId", r."rewardId"
      FROM storefront_referrals r
      LEFT JOIN storefront_orders o ON o.id = r."orderId" AND o."tenantId" = r."tenantId"
      WHERE r."tenantId" = ${tenantId}
        AND r.status = 'rewarded'
        AND r."settledAt" >= ${since}
        AND (o.id IS NULL OR o.status = 'cancelled')
      ORDER BY r."settledAt"
      LIMIT ${SETTLE_BATCH}`,
  );
  for (const ref of dead) await clawBackOne(tenantId, ref);
}

/**
 * A cancelled or purged order gives back the voucher or credit it spent. Two
 * set-based statements; the NOT EXISTS re-checks the order at write time, so
 * an order re-opened a moment ago keeps what it spent.
 */
async function releaseDeadSpends(tenantId: string): Promise<void> {
  const since = new Date(Date.now() - RELEASE_DAYS * DAY_MS);
  await withTenant(tenantId, async (db) => {
    await db.$executeRaw`
      UPDATE customer_rewards cr
      SET "voidedAt" = now(), note = 'Order cancelled, credit returned'
      WHERE cr."tenantId" = ${tenantId}
        AND cr.kind = 'credit' AND cr.amount < 0
        AND cr."usedOrderId" IS NOT NULL AND cr."voidedAt" IS NULL AND cr."usedAt" >= ${since}
        AND NOT EXISTS (
          SELECT 1 FROM storefront_orders o
          WHERE o.id = cr."usedOrderId" AND o."tenantId" = cr."tenantId" AND o.status <> 'cancelled'
        )`;
    await db.$executeRaw`
      UPDATE customer_rewards cr
      SET "usedOrderId" = NULL, "usedAt" = NULL, note = 'Returned from a cancelled order'
      WHERE cr."tenantId" = ${tenantId}
        AND cr.kind = 'voucher'
        AND cr."usedOrderId" IS NOT NULL AND cr."voidedAt" IS NULL AND cr."usedAt" >= ${since}
        AND NOT EXISTS (
          SELECT 1 FROM storefront_orders o
          WHERE o.id = cr."usedOrderId" AND o."tenantId" = cr."tenantId" AND o.status <> 'cancelled'
        )`;
  });
}

// ── Re-opening a cancelled order ─────────────────────────────────────────────

const REOPEN_REFUSED =
  "This order used a customer reward that has been used again since it was cancelled, so it can't be re-opened. Ask the customer to place a new order.";

/**
 * Inside the status-change transaction, when an owner moves an order OUT of
 * "cancelled": take back the voucher or credit it was given back, and restore
 * its referral. Throws RewardClaimError (which aborts the re-open) when the
 * voucher was used elsewhere meanwhile or the credit has since been spent:
 * otherwise the buyer would keep the discount AND the reward.
 */
export async function reinstateOrderRewardsInTx(
  db: TenantTx,
  tenantId: string,
  order: { id: string; discount: unknown },
): Promise<void> {
  const code = String((order.discount as { code?: unknown } | null)?.code ?? "").toUpperCase();
  if (!code) return;

  if (isVoucherCode(code)) {
    const voucher = await db.customerReward.findFirst({ where: { code, kind: "voucher" } });
    if (!voucher || voucher.usedOrderId === order.id) return;
    const taken = await db.customerReward.updateMany({
      where: { id: voucher.id, usedOrderId: null, voidedAt: null },
      data: { usedOrderId: order.id, usedAt: new Date(), note: "" },
    });
    if (taken.count === 0) throw new RewardClaimError(REOPEN_REFUSED);
    return;
  }

  if (isStoreCreditCode(code)) {
    const spend = await db.customerReward.findFirst({ where: { usedOrderId: order.id, kind: "credit" } });
    if (!spend?.voidedAt) return; // never given back
    await lockCustomer(db, tenantId, spend.customerId);
    if ((await balanceOf(db, spend.customerId)) < -spend.amount) throw new RewardClaimError(REOPEN_REFUSED);
    await db.customerReward.updateMany({ where: { id: spend.id }, data: { voidedAt: null, note: "" } });
    return;
  }

  // A referral discount: the referral comes back. If its reward survived the
  // clawback (already spent), it stays rewarded; otherwise it is pending again
  // and settles like a new one.
  const ref = await db.storefrontReferral.findFirst({ where: { orderId: order.id, status: "void" } });
  if (!ref) return;
  const reward = ref.rewardId
    ? await db.customerReward.findFirst({ where: { id: ref.rewardId, voidedAt: null }, select: { id: true } })
    : null;
  await db.storefrontReferral.updateMany({
    where: { id: ref.id, status: "void" },
    data: reward ? { status: "rewarded" } : { status: "pending", settledAt: null, rewardId: null },
  });
}

// ── Codes + summaries ────────────────────────────────────────────────────────

/** The customer's personal code, minted on first ask. */
export async function ensureReferralCode(tenantId: string, customerId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await withTenant(tenantId, async (db) => {
        const me = await db.storefrontCustomer.findFirst({
          where: { id: customerId },
          select: { name: true, referralCode: true },
        });
        if (!me) return null;
        if (me.referralCode) return me.referralCode;
        const code = mintReferralCode(me.name);
        await db.storefrontCustomer.updateMany({
          where: { id: customerId, referralCode: null },
          data: { referralCode: code },
        });
        const after = await db.storefrontCustomer.findFirst({ where: { id: customerId }, select: { referralCode: true } });
        return after?.referralCode ?? null;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  return null;
}

export type MyReward = {
  id: string;
  kind: "voucher" | "credit";
  amount: number;
  code: string | null;
  used: boolean;
  source: string;
  note: string;
  createdAt: string;
};

export type MyReferralSummary = {
  code: string | null;
  friendsJoined: number;
  rewardsEarned: number;
  pending: number;
  creditBalance: number;
  vouchers: MyReward[];
  history: MyReward[];
};

async function readSummary(db: TenantTx, customerId: string): Promise<Omit<MyReferralSummary, "code">> {
  const refs = await db.storefrontReferral.findMany({ where: { referrerId: customerId }, select: { status: true } });
  const rewards = await db.customerReward.findMany({
    where: { customerId, voidedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const list: MyReward[] = rewards.map((r) => ({
    id: r.id,
    kind: r.kind === "credit" ? "credit" : "voucher",
    amount: r.amount,
    code: r.code,
    used: !!r.usedOrderId,
    source: r.source,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  }));
  return {
    friendsJoined: refs.filter((r) => r.status !== "void").length,
    rewardsEarned: refs.filter((r) => r.status === "rewarded").length,
    pending: refs.filter((r) => r.status === "pending").length,
    creditBalance: await balanceOf(db, customerId),
    vouchers: list.filter((r) => r.kind === "voucher" && !r.used),
    history: list,
  };
}

export async function myReferralSummary(tenantId: string, customerId: string): Promise<MyReferralSummary> {
  await settleReferrals(tenantId, { throttle: true });
  const code = await ensureReferralCode(tenantId, customerId);
  const rest = await withTenant(tenantId, (db) => readSummary(db, customerId));
  return { code, ...rest };
}
