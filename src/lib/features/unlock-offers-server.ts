import "server-only";

/**
 * Server half of feature unlocks: counts the store's real activity
 * (StoreSignals), loads the operator's price list, asks the AI (Jev) how well
 * each rule-eligible feature fits, and builds the ranked offers.
 *
 * Every piece fails OPEN to "no offers" / "no AI score" — an upsell must never
 * break the admin. The AI answer is cached per tenant for a day (it only
 * re-ranks; the rules and entitlements stay live on every call).
 */

import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { withTenant } from "@/lib/db/tenant-client";
import { isDemoMode, getDemoPlatformSetting } from "@/lib/demo/fixtures";
import { ACTIVE_ORDERS_WHERE } from "@/lib/orders/trash";
import { getEntitlements } from "./entitlements";
import { FEATURES, FEATURE_META, type FeatureKey } from "./catalog";
import { loadPlatformSettingValue } from "@/lib/platform/platform-setting-cache";
import { jevDecide, type JevQuestion } from "@/lib/ai/jev";
import {
  UNLOCK_PRICES_KEY,
  DEFAULT_UNLOCK_PRICES_CENTS,
  normalizeUnlockSettings,
  parseUnlockTarget,
  unlocksOpenFor,
  type UnlockSettings,
} from "./unlock-pricing";
import { storedTwoWaysMode } from "@/lib/storefront/two-ways-mode";
import { buildUnlockOffers, eligibleUnlockKeys, type StoreSignals, type UnlockOffer } from "./unlock-offers";

const DAY_MS = 24 * 60 * 60 * 1000;
const AI_CACHE_SECONDS = 24 * 60 * 60;

/** Prices + retail/group-buy audience, operator-set (launch defaults when unset). */
export async function getUnlockSettings(): Promise<UnlockSettings> {
  // Nothing saved yet: launch prices, but the program stays OFF until the operator turns it on.
  const fallback: UnlockSettings = {
    enabled: false,
    rollout: "all",
    tenantIds: [],
    prices: { ...DEFAULT_UNLOCK_PRICES_CENTS },
    audience: {},
    visible: {},
  };
  try {
    const value = isDemoMode()
      ? getDemoPlatformSetting(UNLOCK_PRICES_KEY)
      : await loadPlatformSettingValue(UNLOCK_PRICES_KEY);
    return value ? normalizeUnlockSettings(value) : fallback;
  } catch {
    return fallback;
  }
}

/** The store's activity, counted on the server. Zeros on any failure. */
export async function getStoreSignals(tenantId: string, entitled: ReadonlySet<string>): Promise<StoreSignals> {
  const base: StoreSignals = {
    runsGroupBuys: entitled.has(FEATURES.GB_MODULE),
    sellsRetail: true,
    orders: 0,
    orders30d: 0,
    products: 0,
    couriers: 0,
    appOpen: entitled.has(FEATURES.MOBILE_SHOP) || entitled.has(FEATURES.MOBILE_COMMUNITY),
  };
  if (isDemoMode()) return base;
  try {
    const since = new Date(Date.now() - 30 * DAY_MS);
    const [orders, orders30d, products, rounds, branding] = await withTenant(tenantId, (db) =>
      Promise.all([
        db.storefrontOrder.count({ where: ACTIVE_ORDERS_WHERE }),
        db.storefrontOrder.count({ where: { ...ACTIVE_ORDERS_WHERE, createdAt: { gte: since } } }),
        db.product.count({ where: { status: { not: "archived" } } }),
        db.groupBuy.count(),
        db.branding.findUnique({ where: { tenantId }, select: { config: true } }),
      ]),
    );
    const config = (branding?.config ?? {}) as { couriers?: unknown; homeLayout?: unknown; twoWaysMode?: unknown };
    const couriers = config.couriers;
    const runsGroupBuys = base.runsGroupBuys || rounds > 0;
    // Group-buy-only = the GB module is on and the owner hid on-hand selling.
    const gbOnly = entitled.has(FEATURES.GB_MODULE) && storedTwoWaysMode(config).onHand === "hidden";
    return {
      ...base,
      runsGroupBuys,
      sellsRetail: !gbOnly,
      orders,
      orders30d,
      products,
      couriers: Array.isArray(couriers) ? couriers.length : 0,
    };
  } catch (err) {
    console.error("[unlocks] store signals failed", { tenantId, err });
    return base;
  }
}

/** Feature keys this tenant already has an unlock request pending for. */
export async function getPendingUnlockKeys(tenantId: string): Promise<Set<string>> {
  if (isDemoMode()) return new Set();
  try {
    const rows = await prisma.upgradeRequest.findMany({
      where: { tenantId, status: "pending", toPlan: { startsWith: "feature:" } },
      select: { toPlan: true },
    });
    return new Set(
      rows.flatMap((r) => {
        const t = parseUnlockTarget(r.toPlan);
        return t.kind === "feature" ? [t.key] : [];
      }),
    );
  } catch {
    return new Set();
  }
}

/**
 * Ask Jev, once per tenant per day, how likely each eligible feature is worth
 * paying for to THIS store. Question ids are positional (q0, q1…) and mapped
 * back to keys. Null = AI unavailable → rules-only ranking.
 */
function aiScoresFor(tenantId: string, keys: FeatureKey[], signals: StoreSignals) {
  return unstable_cache(
    async (): Promise<Record<string, number> | null> => {
      if (keys.length === 0) return null;
      const questions: Record<string, JevQuestion> = {};
      keys.forEach((key, i) => {
        const meta = FEATURE_META[key];
        questions[`q${i}`] = {
          type: "noul",
          instructions: `Would a small online peptide shop with this activity get real value from "${meta.label}" (${meta.description}) worth a one-time fee?`,
          criteria: { true: "Clearly useful for this shop now", false: "Not useful for this shop yet" },
        };
      });
      const answers = await jevDecide({ state: { store: signals }, questions });
      if (!answers) return null;
      const scores: Record<string, number> = {};
      keys.forEach((key, i) => {
        const a = answers[`q${i}`];
        if (a?.type === "noul") scores[key] = a.noul;
      });
      return scores;
    },
    // Keyed on the eligible set, NOT the raw counts — every new order would
    // otherwise re-ask the AI. The day-long TTL picks up activity changes.
    ["feature-unlock-ai", tenantId, keys.join(",")],
    { revalidate: AI_CACHE_SECONDS, tags: [`tenant:${tenantId}:unlock-ai`] },
  )();
}

export async function getUnlockOffers(tenantId: string, limit?: number): Promise<UnlockOffer[]> {
  const entitled = await getEntitlements(tenantId);
  const [signals, settings, pendingKeys] = await Promise.all([
    getStoreSignals(tenantId, entitled),
    getUnlockSettings(),
    getPendingUnlockKeys(tenantId),
  ]);
  const { prices, audience, visible, enabled } = settings;
  if (!unlocksOpenFor(settings, tenantId)) return [];
  const eligible = eligibleUnlockKeys(entitled, signals, audience);
  let aiScores: Record<string, number> | null = null;
  try {
    aiScores = await aiScoresFor(tenantId, eligible, signals);
  } catch {
    aiScores = null;
  }
  return buildUnlockOffers({ entitled, signals, prices, audience, visible, enabled, pendingKeys, aiScores, limit });
}

const OFFER_CHECK_SECONDS = 5 * 60;
/** Busted when the operator saves prices / switches, so a turned-off add-on vanishes at once. */
export const UNLOCK_SETTINGS_TAG = "platform:feature-unlocks";
const OFFER_SCAN = 30;

/**
 * Is ONE add-on offered to this store right now? Cached 5 minutes per tenant
 * (busted by the tenant tag on submit/approve), because the Live sneak peek
 * asks on every poll and the full offer pipeline is ~8 queries.
 */
export function getCachedOffer(tenantId: string, key: FeatureKey): Promise<{ priceCents: number; pending: boolean } | null> {
  return unstable_cache(
    async () => {
      const offer = (await getUnlockOffers(tenantId, OFFER_SCAN)).find((o) => o.key === key);
      return offer ? { priceCents: offer.priceCents, pending: offer.pending } : null;
    },
    ["feature-unlock-offer", tenantId, key],
    { revalidate: OFFER_CHECK_SECONDS, tags: [`tenant:${tenantId}`, UNLOCK_SETTINGS_TAG] },
  )();
}
