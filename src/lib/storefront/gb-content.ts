// Owner-editable Group Buy storefront copy — the "How group buys work" section
// (title + numbered steps) and the live-round terms line ("Pay now to lock your
// slot. Ships {eta}. COA posted before shipping."). One content object, stored in
// branding.config.groupBuyContent and shared by BOTH surfaces that render this
// copy: the two-ways home (TwoWaysHome) and the dedicated group-buy page
// (GroupBuyPage) — so an edit shows up everywhere at once. Part of the Group Buy
// module: the editor lives in the store admin's Group Buys view and the save
// action sits behind the same groupbuy entitlement gate (actions/group-buys.ts).
//
// The `{eta}` placeholder is replaced at render time with the live round's
// customer-facing delivery ETA (GroupBuy.deliveryEta, e.g. "3–4 weeks after the
// group buy closes"), falling back to "after the round closes" when the round
// carries none — so the copy stays correct as rounds come and go.
//
// Pure + JSON-safe (no React, no DB) so page.tsx normalizes it server-side, the
// client just renders, and it's trivially testable (npm run test:gb-content).

/** The owner-editable copy block. Defaults reproduce today's hardcoded copy. */
export type GroupBuyContent = {
  /** Section heading — the "How group buys work" eyebrow on both surfaces. */
  howTitle: string;
  /** Ordered explainer steps; `{eta}` is replaced with the round's delivery ETA. */
  steps: string[];
  /** Live-round terms line (banner/card); `{eta}` behaves the same. */
  terms: string;
  /** The group-buy card's buy button ("Join GB"). mnm sells its rounds as a
   *  plain cart, so its owner wanted "Add to cart" here instead. */
  joinLabel: string;
  /** The "COA ✓ · third-party tested" line under each group-buy product name.
   *  Off for a store whose products don't all carry a COA (mnm). */
  showCoaNote: boolean;
  /** The "7 of 10 vials, 3 more to complete the kit" bar on product cards.
   *  Off hides it for shoppers only — vials per kit still drives the
   *  supplier report's kits-to-order column. */
  showKitProgress: boolean;
};

/** The on/off fields. A save that omits one keeps the stored value. */
const GB_CONTENT_TOGGLES = ["showCoaNote", "showKitProgress"] as const;

/** Input caps — generous for copy, tight enough to keep the config JSON sane. */
export const GB_CONTENT_LIMITS = {
  maxSteps: 6,
  maxTitleLen: 80,
  maxTextLen: 300,
  maxLabelLen: 24,
} as const;

/** What renders when `{eta}` has no live round ETA to substitute. */
const ETA_FALLBACK = "after the round closes";

// Frozen so a caller mutating a (buggy) shared reference can't rewrite the
// defaults; normalizeGroupBuyContent always hands out fresh copies.
export const GB_CONTENT_DEFAULTS: Readonly<GroupBuyContent> = Object.freeze({
  howTitle: "How group buys work",
  steps: Object.freeze([
    "Browse what's on hand for instant shipping, or join the live group buy for a lower price.",
    "Pay to lock your slot at the group price while the round is open.",
    "When the round closes, we place one bulk order with the supplier.",
    "Your order ships {eta}, COA posted before shipping.",
  ]) as unknown as string[],
  terms: "Pay now to lock your slot. Ships {eta}. COA posted before shipping.",
  joinLabel: "Join GB",
  showCoaNote: true,
  showKitProgress: true,
});

/** The first default step, for a store that sells group buy only (on-hand
 *  way hidden) — the default one invites the shopper to browse on-hand stock. */
export const GB_ONLY_FIRST_STEP =
  "Join the live group buy to lock in the group price on the products you want.";

/**
 * The steps to render. On a group-buy-only store the default on-hand step
 * becomes GB_ONLY_FIRST_STEP — matched on the exact default text, so a step the
 * owner wrote is never rewritten. Returns a new array.
 */
export function gbStepsForWays(steps: readonly string[], onHandHidden: boolean): string[] {
  const onHandStep = GB_CONTENT_DEFAULTS.steps[0];
  return steps.map((s) => (onHandHidden && s === onHandStep ? GB_ONLY_FIRST_STEP : s));
}

/**
 * Normalize the stored (untrusted) config value into a complete GroupBuyContent.
 * Per-field fallback: a blank/invalid field gets its default while the others
 * keep the owner's text — clearing a field in the editor is "reset to default".
 * Steps are trimmed, non-strings/empties dropped, capped at maxSteps; every
 * string is length-capped. Never mutates the input; always returns fresh arrays.
 */
export function normalizeGroupBuyContent(input: unknown): GroupBuyContent {
  const raw =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  const title =
    typeof raw.howTitle === "string"
      ? raw.howTitle.trim().slice(0, GB_CONTENT_LIMITS.maxTitleLen)
      : "";

  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim().slice(0, GB_CONTENT_LIMITS.maxTextLen))
    .filter((s) => s.length > 0)
    .slice(0, GB_CONTENT_LIMITS.maxSteps);

  const terms =
    typeof raw.terms === "string"
      ? raw.terms.trim().slice(0, GB_CONTENT_LIMITS.maxTextLen)
      : "";

  const joinLabel =
    typeof raw.joinLabel === "string"
      ? raw.joinLabel.trim().slice(0, GB_CONTENT_LIMITS.maxLabelLen)
      : "";

  return {
    howTitle: title || GB_CONTENT_DEFAULTS.howTitle,
    steps: steps.length > 0 ? steps : [...GB_CONTENT_DEFAULTS.steps],
    terms: terms || GB_CONTENT_DEFAULTS.terms,
    joinLabel: joinLabel || GB_CONTENT_DEFAULTS.joinLabel,
    // Only an explicit `false` hides: missing / malformed = the default (shown).
    showCoaNote: raw.showCoaNote !== false,
    showKitProgress: raw.showKitProgress !== false,
  };
}

/** Replace every `{eta}` with the round's delivery ETA (or the fallback). */
export function renderGbCopy(text: string, deliveryEta: string): string {
  return text.replaceAll("{eta}", deliveryEta || ETA_FALLBACK);
}

/**
 * The content a copy-editor save should persist. A save that does not carry a
 * `joinLabel` key keeps the stored one — the Pepweb app's editor only knows
 * title/steps/terms, and without this an app save quietly reset mnm's
 * "Add to cart" back to "Join GB". An explicit blank still resets to default.
 * The show/hide toggles work the same way: an editor that doesn't know them
 * (the app) must not switch mnm's hidden COA line and kit bar back on.
 */
export function mergeGroupBuyContentSave(stored: unknown, input: unknown): GroupBuyContent {
  const raw =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const kept = normalizeGroupBuyContent(stored);
  const carried: Record<string, unknown> = {};
  if (!("joinLabel" in raw)) carried.joinLabel = kept.joinLabel;
  for (const key of GB_CONTENT_TOGGLES) {
    if (typeof raw[key] !== "boolean") carried[key] = kept[key];
  }
  return normalizeGroupBuyContent({ ...raw, ...carried });
}
