/**
 * Feature unlocks (pure core): which locked features a store is offered, the
 * price list, the request encoding and the WhatsApp hand-off message.
 *
 *   src/lib/features/unlock-offers.ts, src/lib/features/unlock-pricing.ts
 *
 *   npm run test:feature-unlocks
 */

import assert from "node:assert";
import { lockLiveResponse } from "../src/lib/presence/live";

import { FEATURES, OPERATOR_GRANTABLE } from "../src/lib/features/catalog";
import {
  UNLOCK_RULES,
  OFFERABLE_RULES,
  audienceFits,
  buildUnlockOffers,
  eligibleUnlockKeys,
  type StoreSignals,
} from "../src/lib/features/unlock-offers";
import {
  DEFAULT_UNLOCK_PRICES_CENTS,
  defaultAudienceFor,
  normalizeUnlockAudience,
  normalizeUnlockSettings,
  unlocksOpenFor,
  featureUnlockTarget,
  normalizeUnlockPrices,
  parseUnlockTarget,
  unlockWhatsappMessage,
  unlockWhatsappUrl,
} from "../src/lib/features/unlock-pricing";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}

const RETAIL: StoreSignals = { runsGroupBuys: false, sellsRetail: true, orders: 40, orders30d: 12, products: 20, couriers: 2, appOpen: false };
const GB_STORE: StoreSignals = { ...RETAIL, runsGroupBuys: true };
const GB_ONLY: StoreSignals = { ...RETAIL, runsGroupBuys: true, sellsRetail: false };
const NEW_STORE: StoreSignals = { runsGroupBuys: false, sellsRetail: true, orders: 0, orders30d: 0, products: 0, couriers: 0, appOpen: false };
const prices = { ...DEFAULT_UNLOCK_PRICES_CENTS };
const GB_KEYS = UNLOCK_RULES.map((r) => r.key).filter((k) => k.startsWith("groupbuy."));

console.log("unlock offers");

check("every offerable feature is operator-grantable (approval can grant it on any plan)", () => {
  for (const rule of UNLOCK_RULES) assert.ok(OPERATOR_GRANTABLE.has(rule.key), rule.key);
});

check("every offerable feature has a launch price", () => {
  for (const rule of UNLOCK_RULES) assert.ok((DEFAULT_UNLOCK_PRICES_CENTS[rule.key] ?? 0) > 0, rule.key);
});

check("a retail-only store is never offered group-buy tools", () => {
  const keys = eligibleUnlockKeys(new Set(), RETAIL);
  assert.ok(!keys.some((k) => k.startsWith("groupbuy.")), keys.join(","));
  assert.ok(!keys.includes(FEATURES.STORE_MY_GROUPBUY_ORDER));
  assert.ok(!keys.includes(FEATURES.STORE_TIMELINE));
});

check("a group-buy store (module on) is offered the group-buy add-ons", () => {
  const keys = eligibleUnlockKeys(new Set([FEATURES.GB_MODULE]), GB_STORE);
  assert.ok(keys.includes(FEATURES.GB_SCHEDULED));
  assert.ok(keys.includes(FEATURES.STORE_MY_GROUPBUY_ORDER));
});

check("group-buy children are not offered while the GB module itself is off (would be inert)", () => {
  const keys = eligibleUnlockKeys(new Set(), GB_STORE);
  for (const k of GB_KEYS) {
    if (k === FEATURES.GB_RULES) continue; // independent of the module (masterSwitchFor)
    assert.ok(!keys.includes(k), k);
  }
});

check("already-entitled features are never offered", () => {
  const keys = eligibleUnlockKeys(new Set([FEATURES.STORE_SALES_ANALYTICS]), RETAIL);
  assert.ok(!keys.includes(FEATURES.STORE_SALES_ANALYTICS));
});

check("a brand-new store with no orders gets nothing order-driven", () => {
  const keys = eligibleUnlockKeys(new Set(), NEW_STORE);
  assert.ok(!keys.includes(FEATURES.STORE_SALES_ANALYTICS));
  assert.ok(!keys.includes(FEATURES.NOTIFY_TELEGRAM));
});

check("app features only for stores whose customer app is open", () => {
  assert.ok(!eligibleUnlockKeys(new Set(), RETAIL).includes(FEATURES.MOBILE_PROMO_PUSH));
  assert.ok(eligibleUnlockKeys(new Set(), { ...RETAIL, appOpen: true }).includes(FEATURES.MOBILE_PROMO_PUSH));
});

check("offers are ranked by priority, capped, and the reason quotes real numbers", () => {
  const offers = buildUnlockOffers({ entitled: new Set(), signals: RETAIL, prices, limit: 3 });
  assert.equal(offers.length, 3);
  assert.equal(offers[0].key, FEATURES.STORE_SALES_ANALYTICS);
  assert.match(offers[0].reason, /40 orders/);
  assert.equal(offers[0].priceCents, 99_900);
});

check("an unpriced (₱0) feature is not for sale", () => {
  const offers = buildUnlockOffers({
    entitled: new Set(),
    signals: RETAIL,
    prices: { ...prices, [FEATURES.STORE_SALES_ANALYTICS]: 0 },
  });
  assert.ok(!offers.some((o) => o.key === FEATURES.STORE_SALES_ANALYTICS));
});

check("AI scores re-rank, drop poor fits, flag best fits, but never add a feature", () => {
  const offers = buildUnlockOffers({
    entitled: new Set(),
    signals: RETAIL,
    prices,
    aiScores: {
      [FEATURES.STORE_SALES_ANALYTICS]: 0.1,
      [FEATURES.STORE_COA]: 0.95,
      [FEATURES.GB_SCHEDULED]: 1, // not eligible for retail — must stay out
    },
    limit: 30,
  });
  assert.equal(offers[0].key, FEATURES.STORE_COA);
  assert.ok(offers[0].bestFit);
  assert.ok(!offers.some((o) => o.key === FEATURES.STORE_SALES_ANALYTICS));
  assert.ok(!offers.some((o) => o.key === FEATURES.GB_SCHEDULED));
});

check("a pending purchase stays on top and is flagged", () => {
  const offers = buildUnlockOffers({
    entitled: new Set(),
    signals: RETAIL,
    prices,
    pendingKeys: new Set([FEATURES.STORE_CARD_STUDIO]),
  });
  assert.equal(offers[0].key, FEATURES.STORE_CARD_STUDIO);
  assert.ok(offers[0].pending);
});

console.log("retail / group buy / both");

check("every add-on is offerable (rule or generic), and generic ones start not-for-sale", () => {
  assert.equal(OFFERABLE_RULES.length, OPERATOR_GRANTABLE.size);
  const ruled = new Set(UNLOCK_RULES.map((r) => r.key));
  for (const key of OPERATOR_GRANTABLE) if (!ruled.has(key)) assert.equal(DEFAULT_UNLOCK_PRICES_CENTS[key], undefined, key);
});

check("defaults: group-buy tools are group buy only, the rest are for both", () => {
  assert.equal(defaultAudienceFor(FEATURES.GB_SCHEDULED), "groupbuy");
  assert.equal(defaultAudienceFor(FEATURES.STORE_MY_GROUPBUY_ORDER), "groupbuy");
  assert.equal(defaultAudienceFor(FEATURES.STORE_COA), "both");
});

check("audienceFits: retail needs on-hand selling, group buy needs group buys, both fits all", () => {
  assert.ok(audienceFits("retail", RETAIL) && !audienceFits("retail", GB_ONLY));
  assert.ok(audienceFits("groupbuy", GB_ONLY) && !audienceFits("groupbuy", RETAIL));
  assert.ok(audienceFits("both", RETAIL) && audienceFits("both", GB_ONLY));
});

check("an operator 'retail only' setting hides the feature from a group-buy-only store", () => {
  const ent = new Set([FEATURES.GB_MODULE]);
  assert.ok(eligibleUnlockKeys(ent, GB_ONLY).includes(FEATURES.STORE_COA));
  assert.ok(!eligibleUnlockKeys(ent, GB_ONLY, { [FEATURES.STORE_COA]: "retail" }).includes(FEATURES.STORE_COA));
  assert.ok(eligibleUnlockKeys(ent, GB_STORE, { [FEATURES.STORE_COA]: "retail" }).includes(FEATURES.STORE_COA));
});

check("an operator 'group buy only' setting hides the feature from a retail store", () => {
  assert.ok(!eligibleUnlockKeys(new Set(), RETAIL, { [FEATURES.STORE_REVIEWS]: "groupbuy" }).includes(FEATURES.STORE_REVIEWS));
});

check("normalizeUnlockAudience keeps only valid keys and values", () => {
  assert.deepEqual(
    normalizeUnlockAudience({ audience: { [FEATURES.STORE_COA]: "retail", [FEATURES.STORE_REVIEWS]: "everyone", "x.y": "both" } }),
    { [FEATURES.STORE_COA]: "retail" },
  );
});

check("Live view (app) is offered to stores without Sales Analytics, never to those that have it", () => {
  assert.ok(eligibleUnlockKeys(new Set(), RETAIL).includes(FEATURES.MOBILE_LIVE_VIEW));
  assert.ok(!eligibleUnlockKeys(new Set([FEATURES.STORE_SALES_ANALYTICS]), RETAIL).includes(FEATURES.MOBILE_LIVE_VIEW));
});

check("a locked Live view sneak peek keeps the real totals but never sends who/where", () => {
  const full = { total: 3, web: 2, app: 1, visitors: [{ id: "v1" }], places: [{ label: "Cebu" }], more: 4, last24h: 18 };
  const locked = lockLiveResponse(full, { priceCents: 49_900, pending: false });
  assert.equal(locked.total, 3);
  assert.equal(locked.last24h, 18);
  assert.deepEqual(locked.visitors, []);
  assert.deepEqual(locked.places, []);
  assert.equal(locked.more, 0);
  assert.deepEqual(locked.locked, { priceCents: 49_900, pending: false });
  assert.equal(full.visitors.length, 1, "input must not be mutated");
});

console.log("operator switches");

check("master switch OFF = no offers at all", () => {
  assert.deepEqual(buildUnlockOffers({ entitled: new Set(), signals: RETAIL, prices, enabled: false }), []);
});

check("a feature switched to Hidden is never offered, even with a price", () => {
  const offers = buildUnlockOffers({ entitled: new Set(), signals: RETAIL, prices, visible: { [FEATURES.STORE_SALES_ANALYTICS]: false }, limit: 40 });
  assert.ok(!offers.some((o) => o.key === FEATURES.STORE_SALES_ANALYTICS));
  assert.ok(offers.some((o) => o.key === FEATURES.STORE_COA));
});

check("nothing saved yet → program starts OFF; saved switches round-trip", () => {
  assert.equal(normalizeUnlockSettings(null).enabled, false);
  const s = normalizeUnlockSettings({ enabled: true, visible: { [FEATURES.STORE_COA]: false, "x.y": false, [FEATURES.STORE_REVIEWS]: "no" } });
  assert.equal(s.enabled, true);
  assert.deepEqual(s.visible, { [FEATURES.STORE_COA]: false });
});

check("rollout: all stores, or only the picked ones (and never while the main switch is off)", () => {
  const base = normalizeUnlockSettings({ enabled: true, rollout: "selected", tenantIds: ["t-mnm", "t-mnm", 42, ""] });
  assert.deepEqual(base.tenantIds, ["t-mnm"]);
  assert.ok(unlocksOpenFor(base, "t-mnm"));
  assert.ok(!unlocksOpenFor(base, "t-other"));
  assert.ok(unlocksOpenFor({ ...base, rollout: "all" }, "t-other"));
  assert.ok(!unlocksOpenFor({ ...base, enabled: false }, "t-mnm"));
  assert.equal(normalizeUnlockSettings({ rollout: "weird" }).rollout, "all");
});

console.log("unlock pricing + requests");

check("normalizeUnlockPrices drops junk and keeps 0 as not-for-sale", () => {
  const p = normalizeUnlockPrices({
    prices: { [FEATURES.STORE_COA]: 12345.6, "not.a.feature": 100, [FEATURES.STORE_REVIEWS]: -1, [FEATURES.STORE_PROTOCOLS]: 0 },
  });
  assert.deepEqual(p, { [FEATURES.STORE_COA]: 12346, [FEATURES.STORE_PROTOCOLS]: 0 });
});

check("normalizeUnlockPrices falls back to the launch list on garbage", () => {
  assert.deepEqual(normalizeUnlockPrices(null), { ...DEFAULT_UNLOCK_PRICES_CENTS });
  assert.deepEqual(normalizeUnlockPrices({ prices: [] }), { ...DEFAULT_UNLOCK_PRICES_CENTS });
});

check("request target round-trips; plan upgrades and unknown keys are told apart", () => {
  const t = parseUnlockTarget(featureUnlockTarget(FEATURES.STORE_COA));
  assert.equal(t.kind, "feature");
  assert.equal(parseUnlockTarget("pro").kind, "plan");
  assert.equal(parseUnlockTarget("feature:nope").kind, "unknown-feature");
});

check("WhatsApp message greets Jonina, names the business, the feature and asks for proof", () => {
  const msg = unlockWhatsappMessage({ businessName: "HP Glow", featureLabel: "Sales Analytics", priceLabel: "₱999", payMethod: "GCash" });
  assert.match(msg, /^Hello Jonina/);
  assert.match(msg, /HP Glow/);
  assert.match(msg, /Sales Analytics/);
  assert.match(msg, /via GCash/);
  assert.match(msg, /proof of payment/);
});

check("WhatsApp URL is a wa.me link with the message encoded", () => {
  const url = unlockWhatsappUrl({ businessName: "A & B", featureLabel: "Reviews", priceLabel: "₱499" });
  assert.match(url, /^https:\/\/wa\.me\/\d+\?text=/);
  assert.ok(url.includes(encodeURIComponent("A & B")));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
