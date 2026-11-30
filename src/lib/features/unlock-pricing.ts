/**
 * Feature unlocks: prices, the request encoding, and the WhatsApp hand-off.
 *
 * A store owner can buy ONE add-on feature (a one-time payment) from their
 * admin. The operator sets each feature's price in Super Admin → Upgrades
 * ("feature_unlock_prices" PlatformSetting); a feature with no price (or ₱0)
 * is not for sale and never shows as a locked card.
 *
 * The purchase rides the existing UpgradeRequest queue so there is ONE review
 * inbox. A feature unlock is told apart from a plan upgrade by its target:
 * `toPlan = "feature:<key>"` (plan upgrades keep a bare plan key). That keeps
 * the deploy free of a schema change — parse it with parseUnlockTarget, never
 * by hand.
 *
 * Pure and client-safe (test:feature-unlocks).
 */

import { FEATURES, FEATURE_META, type FeatureKey } from "./catalog";
import { contactWhatsappUrl } from "@/marketing/config";

export const UNLOCK_PRICES_KEY = "feature_unlock_prices";

/** Max one-time price an operator can set (₱100,000). */
export const MAX_UNLOCK_PRICE_CENTS = 10_000_000;

/** The launch price list (one-time, PHP centavos). Operator-editable. */
export const DEFAULT_UNLOCK_PRICES_CENTS: Readonly<Partial<Record<FeatureKey, number>>> = {
  [FEATURES.STORE_SALES_ANALYTICS]: 99_900,
  [FEATURES.NOTIFY_TELEGRAM]: 29_900,
  [FEATURES.STORE_REVIEWS]: 49_900,
  [FEATURES.STORE_COA]: 49_900,
  [FEATURES.STORE_PROTOCOLS]: 49_900,
  [FEATURES.STORE_PROTOCOL_DETAILS]: 29_900,
  [FEATURES.STORE_RECON_VIDEOS]: 39_900,
  [FEATURES.STORE_NEEDLE_CHOICE]: 29_900,
  [FEATURES.STORE_VOUCHER_LADDER]: 69_900,
  [FEATURES.STORE_FREE_SHIPPING_THRESHOLD]: 39_900,
  [FEATURES.STORE_SALE_CAMPAIGN]: 79_900,
  [FEATURES.STORE_CUSTOMER_ACCOUNTS]: 79_900,
  [FEATURES.STORE_STAFF_ACCOUNTS]: 99_900,
  [FEATURES.STORE_BUYER_CONTACT]: 39_900,
  [FEATURES.STORE_COURIER_BOOKING]: 19_900,
  [FEATURES.STORE_CATEGORY_SECTIONS]: 49_900,
  [FEATURES.STORE_CARD_STUDIO]: 59_900,
  [FEATURES.STORE_TIMELINE]: 29_900,
  [FEATURES.GB_SCHEDULED]: 49_900,
  [FEATURES.GB_REPORT_AUTO_ON_CLOSE]: 39_900,
  [FEATURES.GB_RULES]: 59_900,
  [FEATURES.GB_PAID_ACCESS]: 99_900,
  [FEATURES.GB_BUNUAN]: 99_900,
  [FEATURES.GB_LIGWAK]: 99_900,
  [FEATURES.STORE_MY_GROUPBUY_ORDER]: 49_900,
  [FEATURES.GB_TWO_WAYS_HOME]: 99_900,
  [FEATURES.MOBILE_PROMO_PUSH]: 59_900,
  [FEATURES.MOBILE_TRACKER]: 99_900,
  [FEATURES.MOBILE_LIVE_VIEW]: 49_900,
};

export type UnlockPrices = Partial<Record<FeatureKey, number>>;

const KNOWN_KEYS = new Set<string>(Object.keys(FEATURE_META));

/**
 * Untrusted/stored → a clean price map. Unknown keys, non-numbers, negatives
 * and absurd values are dropped; 0 is kept (it means "not for sale").
 * A missing/garbage value falls back to the launch defaults.
 */
export function normalizeUnlockPrices(input: unknown): UnlockPrices {
  const raw = (input as { prices?: unknown } | null)?.prices;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_UNLOCK_PRICES_CENTS };
  const out: UnlockPrices = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!KNOWN_KEYS.has(key)) continue;
    const cents = typeof value === "number" ? Math.round(value) : NaN;
    if (!Number.isFinite(cents) || cents < 0 || cents > MAX_UNLOCK_PRICE_CENTS) continue;
    out[key as FeatureKey] = cents;
  }
  return out;
}

/** The price a feature sells for, or null when it is not for sale. */
export function unlockPriceFor(prices: UnlockPrices, key: FeatureKey): number | null {
  const cents = prices[key];
  return typeof cents === "number" && cents > 0 ? cents : null;
}

// ── Who a feature is for (operator-set) ────────────────────────────────────

/**
 * Which kind of store a feature is offered to:
 *   retail    stores that sell on-hand stock (retail-only or both ways)
 *   groupbuy  stores that run group buys (GB-only or both ways)
 *   both      every store
 * Stored next to the prices in the same "feature_unlock_prices" setting.
 */
export const FEATURE_AUDIENCES = ["retail", "groupbuy", "both"] as const;
export type FeatureAudience = (typeof FEATURE_AUDIENCES)[number];
export type UnlockAudience = Partial<Record<FeatureKey, FeatureAudience>>;

export const AUDIENCE_LABELS: Readonly<Record<FeatureAudience, string>> = {
  retail: "Retail only",
  groupbuy: "Group buy only",
  both: "Both",
};

/** Built-in default: group-buy tools are for group-buy stores, the rest for everyone. */
export function defaultAudienceFor(key: FeatureKey): FeatureAudience {
  if (key.startsWith("groupbuy.")) return "groupbuy";
  if (key === FEATURES.STORE_MY_GROUPBUY_ORDER || key === FEATURES.SA_SECTION_GROUP_BUYS) return "groupbuy";
  if (key === FEATURES.STORE_TIMELINE) return "groupbuy";
  return "both";
}

/** The operator's choice, else the built-in default. */
export function audienceFor(audience: UnlockAudience, key: FeatureKey): FeatureAudience {
  return audience[key] ?? defaultAudienceFor(key);
}

/** Untrusted/stored → only valid keys with valid audiences. */
export function normalizeUnlockAudience(input: unknown): UnlockAudience {
  const raw = (input as { audience?: unknown } | null)?.audience;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: UnlockAudience = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!KNOWN_KEYS.has(key)) continue;
    if ((FEATURE_AUDIENCES as readonly unknown[]).includes(value)) out[key as FeatureKey] = value as FeatureAudience;
  }
  return out;
}

/** Per add-on "Visible to stores" switch. Missing = visible (a price alone sells it). */
export type UnlockVisibility = Partial<Record<FeatureKey, boolean>>;

/** Which stores see paid add-ons while the master switch is ON. */
export type UnlockRollout = "all" | "selected";

export type UnlockSettings = {
  /** Master switch: OFF = no store sees any paid add-on, unlock page or sneak peek. */
  enabled: boolean;
  /** "all" = every store; "selected" = only the stores in `tenantIds`. */
  rollout: UnlockRollout;
  /** Tenant ids allowed when rollout is "selected". */
  tenantIds: string[];
  prices: UnlockPrices;
  audience: UnlockAudience;
  visible: UnlockVisibility;
};

/** Untrusted/stored → only known keys with real booleans. */
export function normalizeUnlockVisibility(input: unknown): UnlockVisibility {
  const raw = (input as { visible?: unknown } | null)?.visible;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: UnlockVisibility = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (KNOWN_KEYS.has(key) && typeof value === "boolean") out[key as FeatureKey] = value;
  }
  return out;
}

const MAX_ROLLOUT_TENANTS = 1000;
const MAX_TENANT_ID = 64;

/** Untrusted/stored → a deduped list of plausible tenant ids. */
export function normalizeTenantIds(input: unknown): string[] {
  const raw = (input as { tenantIds?: unknown } | null)?.tenantIds;
  if (!Array.isArray(raw)) return [];
  const ids = raw.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_TENANT_ID);
  return [...new Set(ids)].slice(0, MAX_ROLLOUT_TENANTS);
}

/** Does this store see paid add-ons at all? (master switch AND rollout) */
export function unlocksOpenFor(settings: Pick<UnlockSettings, "enabled" | "rollout" | "tenantIds">, tenantId: string): boolean {
  if (!settings.enabled) return false;
  return settings.rollout === "all" || settings.tenantIds.includes(tenantId);
}

/** Nothing saved yet → the program starts OFF until the operator turns it on. */
export function normalizeUnlockSettings(input: unknown): UnlockSettings {
  const rollout = (input as { rollout?: unknown } | null)?.rollout;
  return {
    enabled: (input as { enabled?: unknown } | null)?.enabled === true,
    rollout: rollout === "selected" ? "selected" : "all",
    tenantIds: normalizeTenantIds(input),
    prices: normalizeUnlockPrices(input),
    audience: normalizeUnlockAudience(input),
    visible: normalizeUnlockVisibility(input),
  };
}

/** Is this add-on switched on for stores? (master switch is checked separately) */
export function isUnlockVisible(visible: UnlockVisibility, key: FeatureKey): boolean {
  return visible[key] !== false;
}

// ── Request target encoding ────────────────────────────────────────────────

const FEATURE_TARGET_PREFIX = "feature:";

/** The UpgradeRequest.toPlan value for a feature unlock. */
export function featureUnlockTarget(key: FeatureKey): string {
  return `${FEATURE_TARGET_PREFIX}${key}`;
}

/**
 * What an UpgradeRequest asks for: a plan upgrade (bare plan key) or a feature
 * unlock. An unknown feature key is reported as such so the operator queue can
 * refuse to approve it instead of granting garbage.
 */
export type UnlockTarget =
  | { kind: "plan"; plan: string }
  | { kind: "feature"; key: FeatureKey; label: string }
  | { kind: "unknown-feature"; raw: string };

export function parseUnlockTarget(toPlan: string): UnlockTarget {
  if (!toPlan.startsWith(FEATURE_TARGET_PREFIX)) return { kind: "plan", plan: toPlan };
  const raw = toPlan.slice(FEATURE_TARGET_PREFIX.length);
  if (!KNOWN_KEYS.has(raw)) return { kind: "unknown-feature", raw };
  const key = raw as FeatureKey;
  return { kind: "feature", key, label: FEATURE_META[key].label };
}

// ── WhatsApp hand-off ──────────────────────────────────────────────────────

export type UnlockMessageInput = {
  businessName: string;
  featureLabel: string;
  priceLabel: string;
  payMethod?: string;
};

/** The message the owner copies/sends to the platform after paying. */
export function unlockWhatsappMessage(input: UnlockMessageInput): string {
  const business = input.businessName.trim() || "my store";
  const paidWith = input.payMethod?.trim() ? ` via ${input.payMethod.trim()}` : "";
  return [
    "Hello Jonina! 👋",
    "",
    `This is ${business}. I'd like to unlock *${input.featureLabel}* (${input.priceLabel}, one-time).`,
    `I've paid${paidWith}. Here's my proof of payment:`,
  ].join("\n");
}

/** wa.me link to the platform's WhatsApp with the message prefilled. */
export function unlockWhatsappUrl(input: UnlockMessageInput): string {
  return contactWhatsappUrl(unlockWhatsappMessage(input));
}
