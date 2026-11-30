/**
 * Which locked features a store is OFFERED — "only show what they need".
 *
 * Each offerable feature has a `fit` rule over the store's real activity
 * (StoreSignals) and a `reason` written from that same data, so a retail-only
 * store is never pitched group-buy tools and a group-buy store sees the
 * group-buy add-ons. On top of the rules an optional AI score (Jev, see
 * unlock-offers-server.ts) re-ranks the eligible list; with no score the
 * catalog priority decides. The AI can only RE-ORDER or drop an offer — it can
 * never add one the rules didn't allow.
 *
 * Only OPERATOR_GRANTABLE features are offered: approval grants them as a
 * per-tenant override, which works on every plan. A child feature is offered
 * only while its master switch (masterSwitchFor) is already on — otherwise the
 * purchase would be inert.
 *
 * Pure and client-safe (test:feature-unlocks).
 */

import { FEATURES, FEATURE_META, OPERATOR_GRANTABLE, type FeatureKey } from "./catalog";
import { masterSwitchFor } from "./plan-scope";
import {
  audienceFor,
  isUnlockVisible,
  type UnlockVisibility,
  unlockPriceFor,
  type FeatureAudience,
  type UnlockAudience,
  type UnlockPrices,
} from "./unlock-pricing";

/** The facts the rules read — counted server-side, never sent by the client. */
export type StoreSignals = {
  /** Group Buy module granted or the store has ever run a round. */
  runsGroupBuys: boolean;
  /** The store sells on-hand stock (false only for a group-buy-only store). */
  sellsRetail: boolean;
  /** Active (non-trashed) orders, all time. */
  orders: number;
  /** Active orders in the last 30 days. */
  orders30d: number;
  /** Non-archived products. */
  products: number;
  /** Couriers the owner has configured. */
  couriers: number;
  /** The customer app is open for this store (MOBILE_SHOP or MOBILE_COMMUNITY). */
  appOpen: boolean;
};

/** Which mock the blurred preview card draws. */
export type UnlockPreview = "chart" | "list" | "chat" | "badge" | "calendar";

type OfferRule = {
  key: FeatureKey;
  /** Higher = shown first when no AI score is available. */
  priority: number;
  preview: UnlockPreview;
  fit: (s: StoreSignals, has: (k: FeatureKey) => boolean) => boolean;
  reason: (s: StoreSignals) => string;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The curated list. Order is irrelevant — `priority` ranks. */
export const UNLOCK_RULES: readonly OfferRule[] = [
  // ── Every selling store ────────────────────────────────────────────────
  {
    key: FEATURES.STORE_SALES_ANALYTICS, priority: 100, preview: "chart",
    fit: (s) => s.orders >= 5,
    reason: (s) => `You've had ${plural(s.orders, "order")}. See which products and days bring in the most money, with daily, weekly and monthly reports.`,
  },
  {
    key: FEATURES.NOTIFY_TELEGRAM, priority: 90, preview: "chat",
    fit: (s) => s.orders >= 1,
    reason: () => "Get a Telegram alert the moment an order comes in, so you never miss a sale.",
  },
  {
    key: FEATURES.STORE_REVIEWS, priority: 80, preview: "list",
    fit: (s) => s.orders >= 3,
    reason: (s) => `${plural(s.orders, "order")} means happy buyers. Show their reviews so new visitors trust you faster.`,
  },
  {
    key: FEATURES.STORE_VOUCHER_LADDER, priority: 75, preview: "badge",
    fit: (s) => s.orders >= 10,
    reason: () => `"Spend ₱500 more, get ₱100 off" nudges buyers to add one more item to every cart.`,
  },
  {
    key: FEATURES.STORE_SALE_CAMPAIGN, priority: 70, preview: "calendar",
    fit: (s) => s.orders >= 10,
    reason: () => "Run a timed sale (11.11, payday) with a countdown bar that switches prices on and off by itself.",
  },
  {
    key: FEATURES.STORE_FREE_SHIPPING_THRESHOLD, priority: 65, preview: "badge",
    fit: (s) => s.orders >= 5 && s.couriers >= 1,
    reason: () => `"Free shipping over ₱X" with an "add ₱X more" bar in the cart lifts your average order.`,
  },
  {
    key: FEATURES.STORE_CUSTOMER_ACCOUNTS, priority: 60, preview: "list",
    fit: (s) => s.orders >= 15,
    reason: (s) => `With ${plural(s.orders, "order")}, repeat buyers can log in, see their order history and reorder in seconds.`,
  },
  {
    key: FEATURES.STORE_STAFF_ACCOUNTS, priority: 58, preview: "list",
    fit: (s) => s.orders30d >= 30,
    reason: (s) => `${plural(s.orders30d, "order")} this month is a lot for one person. Give helpers their own login with only the tools they need.`,
  },
  {
    key: FEATURES.STORE_BUYER_CONTACT, priority: 55, preview: "chat",
    fit: (s) => s.orders30d >= 10,
    reason: () => "Save each buyer's WhatsApp/Telegram on the order and send ready-made status updates in one tap.",
  },
  {
    key: FEATURES.STORE_COURIER_BOOKING, priority: 40, preview: "badge",
    fit: (s) => s.couriers >= 1,
    reason: () => "Add a booking link to your courier (e.g. Lalamove) so buyers book their own pickup at checkout.",
  },
  // ── Peptide catalog content ────────────────────────────────────────────
  {
    key: FEATURES.STORE_COA, priority: 72, preview: "list",
    fit: (s) => s.products >= 1,
    reason: () => "Post lab reports (COAs) so buyers can check purity before they pay. Fewer \"legit ba?\" questions.",
  },
  {
    key: FEATURES.STORE_PROTOCOLS, priority: 68, preview: "list",
    fit: (s) => s.products >= 1,
    reason: () => "Publish dosing guides so customers stop asking the same questions in chat.",
  },
  {
    key: FEATURES.STORE_PROTOCOL_DETAILS, priority: 45, preview: "list",
    fit: (_s, has) => has(FEATURES.STORE_PROTOCOLS),
    reason: () => "Add how-to steps, precautions and storage tips to each protocol you already publish.",
  },
  {
    key: FEATURES.STORE_RECON_VIDEOS, priority: 50, preview: "chart",
    fit: (s) => s.products >= 1,
    reason: () => "Share reconstitution how-to videos with a link you can paste in any chat.",
  },
  {
    key: FEATURES.STORE_NEEDLE_CHOICE, priority: 35, preview: "badge",
    fit: (s) => s.orders >= 5,
    reason: () => "Let buyers pick their needle size at checkout so you pack the right one every time.",
  },
  {
    key: FEATURES.STORE_CATEGORY_SECTIONS, priority: 38, preview: "list",
    fit: (s) => s.products >= 15,
    reason: (s) => `${plural(s.products, "product")} is a lot to scroll. Group them into sections with a sticky category bar.`,
  },
  {
    key: FEATURES.STORE_CARD_STUDIO, priority: 30, preview: "badge",
    fit: (s) => s.products >= 5,
    reason: () => "Restyle your product cards (badges, layouts, fonts) so your shop looks like your brand.",
  },
  // ── Group-buy stores only ──────────────────────────────────────────────
  {
    key: FEATURES.GB_SCHEDULED, priority: 85, preview: "calendar",
    fit: () => true,
    reason: () => "Schedule the next round to open and close by itself. No more staying up to flip the switch.",
  },
  {
    key: FEATURES.GB_REPORT_AUTO_ON_CLOSE, priority: 82, preview: "chart",
    fit: () => true,
    reason: () => "Supplier and customer reports are generated the moment a round closes, ready to send.",
  },
  {
    key: FEATURES.STORE_MY_GROUPBUY_ORDER, priority: 78, preview: "list",
    fit: () => true,
    reason: () => "Buyers look up their own round orders and balance with email + phone, so fewer \"magkano na po?\" messages.",
  },
  {
    key: FEATURES.GB_RULES, priority: 62, preview: "badge",
    fit: () => true,
    reason: () => "Enforce the peptide ↔ bac water ratio automatically so carts are always complete.",
  },
  {
    key: FEATURES.GB_BUNUAN, priority: 60, preview: "chart",
    fit: () => true,
    reason: () => "After a round, keep only unfinished kits buyable until every kit is full (Bunuan).",
  },
  {
    key: FEATURES.GB_LIGWAK, priority: 58, preview: "list",
    fit: () => true,
    reason: () => "Leftover vials that don't make a kit are allocated and re-totalled for you (Ligwak).",
  },
  {
    key: FEATURES.GB_PAID_ACCESS, priority: 48, preview: "badge",
    fit: () => true,
    reason: () => "Charge a join fee and approve who can see a round's prices.",
  },
  {
    key: FEATURES.GB_TWO_WAYS_HOME, priority: 52, preview: "list",
    fit: (s) => s.products >= 1,
    reason: () => "Sell on-hand stock and run your group buy side by side on one home page.",
  },
  {
    key: FEATURES.STORE_TIMELINE, priority: 42, preview: "calendar",
    fit: (s) => s.orders >= 1 || s.runsGroupBuys,
    reason: () => "Show buyers where the round is (ordering → paid → shipped) right on your Track page.",
  },
  // ── App exclusive ──────────────────────────────────────────────────────
  {
    key: FEATURES.MOBILE_LIVE_VIEW, priority: 88, preview: "chat",
    // Sales Analytics already includes Live view, so never sell it twice.
    fit: (s, has) => !has(FEATURES.STORE_SALES_ANALYTICS) && (s.orders >= 1 || s.products >= 1),
    reason: () => "See who is on your store right now, what they're looking at and who is at checkout, live in your app.",
  },
  // ── Customer app stores only ───────────────────────────────────────────
  {
    key: FEATURES.MOBILE_PROMO_PUSH, priority: 66, preview: "chat",
    fit: (s) => s.appOpen,
    reason: () => "Send promo and event notifications straight to your app customers' phones.",
  },
  {
    key: FEATURES.MOBILE_TRACKER, priority: 44, preview: "calendar",
    fit: (s) => s.appOpen,
    reason: () => "Your app customers log doses and vials in a Peptide Tracker, so they keep coming back to your app.",
  },
];

/**
 * Does this kind of store match the feature's audience? Retail = sells on-hand
 * stock; group buy = runs group buys. A store doing both matches all three.
 */
export function audienceFits(audience: FeatureAudience, s: StoreSignals): boolean {
  if (audience === "retail") return s.sellsRetail;
  if (audience === "groupbuy") return s.runsGroupBuys;
  return true;
}

/**
 * Add-ons with no hand-written rule are still sellable once the operator gives
 * them a price: they fit any store with products and pitch with the catalog
 * description. None has a launch price, so nothing new is offered by default.
 */
const GENERIC_PRIORITY = 20;
const RULED = new Set<string>(UNLOCK_RULES.map((r) => r.key));
const GENERIC_RULES: readonly OfferRule[] = [...OPERATOR_GRANTABLE]
  .filter((key) => !RULED.has(key))
  .map((key) => ({
    key,
    priority: GENERIC_PRIORITY,
    preview: "badge" as const,
    fit: (s: StoreSignals) => s.products >= 1,
    reason: () => FEATURE_META[key].description,
  }));

/** Every add-on that can be sold individually (all operator-grantable features). */
export const OFFERABLE_RULES: readonly OfferRule[] = [...UNLOCK_RULES, ...GENERIC_RULES];

/** A locked feature offered to one store. JSON-safe (crosses the action boundary). */
export type UnlockOffer = {
  key: FeatureKey;
  label: string;
  description: string;
  reason: string;
  priceCents: number;
  preview: UnlockPreview;
  /** An unlock for this feature is already waiting for review. */
  pending: boolean;
  /** AI thinks this is an especially good fit (score ≥ BEST_FIT). */
  bestFit: boolean;
};

export type BuildOffersInput = {
  entitled: ReadonlySet<string>;
  signals: StoreSignals;
  prices: UnlockPrices;
  /** Operator's retail / group buy / both choices (defaults fill the gaps). */
  audience?: UnlockAudience;
  /** Operator's per add-on "Visible to stores" switches (missing = visible). */
  visible?: UnlockVisibility;
  /** Master switch. false = no offers at all. Defaults to true for callers that already checked it. */
  enabled?: boolean;
  pendingKeys?: ReadonlySet<string>;
  /** Optional AI fit score per feature key, 0..1. */
  aiScores?: Readonly<Record<string, number>> | null;
  limit?: number;
};

export const DEFAULT_OFFER_LIMIT = 6;
/** Below this AI score an offer is dropped as "not for this store". */
export const AI_DROP_BELOW = 0.2;
export const BEST_FIT = 0.7;
const NEUTRAL_SCORE = 0.5;

/** Keys the rules allow for this store, before pricing/AI. Used to ask the AI. */
export function eligibleUnlockKeys(
  entitled: ReadonlySet<string>,
  signals: StoreSignals,
  audience: UnlockAudience = {},
): FeatureKey[] {
  const has = (k: FeatureKey) => entitled.has(k);
  return OFFERABLE_RULES.filter((rule) => {
    if (has(rule.key) || !OPERATOR_GRANTABLE.has(rule.key)) return false;
    if (!audienceFits(audienceFor(audience, rule.key), signals)) return false;
    const master = masterSwitchFor(rule.key);
    if (master && !has(master)) return false;
    return rule.fit(signals, has);
  }).map((rule) => rule.key);
}

/** The ranked offers one store sees. */
export function buildUnlockOffers(input: BuildOffersInput): UnlockOffer[] {
  const { entitled, signals, prices, pendingKeys, aiScores } = input;
  if (input.enabled === false) return [];
  const visible = input.visible ?? {};
  const eligible = new Set(
    eligibleUnlockKeys(entitled, signals, input.audience).filter((k) => isUnlockVisible(visible, k)),
  );
  const scoreOf = (k: FeatureKey) => (aiScores ? aiScores[k] : undefined);

  const ranked = OFFERABLE_RULES.filter((rule) => eligible.has(rule.key))
    .map((rule) => ({ rule, price: unlockPriceFor(prices, rule.key), score: scoreOf(rule.key) }))
    .filter(({ price, score }) => price !== null && (score === undefined || score >= AI_DROP_BELOW))
    .sort((a, b) => {
      // Pending purchases stay visible at the top so the owner sees "in review".
      const pa = pendingKeys?.has(a.rule.key) ? 1 : 0;
      const pb = pendingKeys?.has(b.rule.key) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      // With AI scores, an unscored offer ranks as neutral (0.5) — never above a strong fit.
      if (aiScores) {
        const sa = a.score ?? NEUTRAL_SCORE;
        const sb = b.score ?? NEUTRAL_SCORE;
        if (sa !== sb) return sb - sa;
      }
      return b.rule.priority - a.rule.priority;
    });

  return ranked.slice(0, input.limit ?? DEFAULT_OFFER_LIMIT).map(({ rule, price, score }) => ({
    key: rule.key,
    label: FEATURE_META[rule.key].label,
    description: FEATURE_META[rule.key].description,
    reason: rule.reason(signals),
    priceCents: price as number,
    preview: rule.preview,
    pending: pendingKeys?.has(rule.key) === true,
    bestFit: score !== undefined && score >= BEST_FIT,
  }));
}
