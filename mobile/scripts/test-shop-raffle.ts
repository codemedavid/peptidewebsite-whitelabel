// The raffle promo's pure rules IN THE APP (src/features/shop/lib/raffle.ts),
// held to the website's src/lib/storefront/raffle.ts wording and math, plus
// the slots that ride the quote / order bodies (lib/checkout.ts).
// Run: npx tsx scripts/test-shop-raffle.ts
import assert from "node:assert/strict";
import type { ShopCheckoutConfig, ShopQuote, ShopRaffle } from "@shop-contract";
import {
  FALLBACK_RAFFLE_RULES,
  RAFFLE_MAX_SLOTS,
  chanceToWinText,
  clampSlots,
  howToJoin,
  isRaffleLive,
  maxSlotsFor,
  prizeNamesLine,
  rafflePhotos,
  raffleRulesFor,
  slotAvailability,
  slotsMeter,
  slotsOverText,
  slotsSoldOut,
  parseStoredSlots,
  productSpend,
  quoteEntriesText,
  raffleNudgeText,
  raffleProgress,
  slotsAllowed,
  ticketsEarned,
} from "../src/features/shop/lib/raffle";
import { checkoutError, emptyForm, isSlotOnly, orderRequest, quoteRequest } from "../src/features/shop/lib/checkout";
import { serializeCart } from "../src/features/shop/lib/cart";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const peso = (n: number) => `₱${n.toLocaleString("en-US")}`;
const RAFFLE: ShopRaffle = {
  id: "r1",
  title: "Raffle Promo",
  startsAt: "2026-12-01T00:00:00.000Z",
  endsAt: "2027-02-01T00:00:00.000Z",
  prizes: [{ id: "p1", name: "HIFU", image: "https://ik.imagekit.io/x/hifu.jpg" }],
  ticketEvery: 3000,
  slotPrice: 350,
  slotSales: "standalone",
  mechanics: "",
  permitNo: "",
  showBubble: true,
};

test("live only inside [startsAt, endsAt)", () => {
  assert.equal(isRaffleLive(RAFFLE, Date.parse(RAFFLE.startsAt) - 1), false);
  assert.equal(isRaffleLive(RAFFLE, Date.parse(RAFFLE.startsAt)), true);
  assert.equal(isRaffleLive(RAFFLE, Date.parse(RAFFLE.endsAt)), false);
  assert.equal(isRaffleLive(null, Date.now()), false);
});

test("tickets and nudge copy match the website", () => {
  assert.equal(ticketsEarned(RAFFLE, 2999.999), 1);
  assert.equal(ticketsEarned(RAFFLE, 5999), 1);
  assert.equal(raffleNudgeText(RAFFLE, raffleProgress(RAFFLE, 2350), peso), "Add ₱650 more for a chance to win HIFU");
  assert.equal(raffleNudgeText(RAFFLE, raffleProgress(RAFFLE, 3000), peso), "You earned 1 raffle entry. Add ₱3,000 more for another");
  assert.equal(raffleNudgeText(RAFFLE, raffleProgress({ ticketEvery: 0 }, 9000), peso), "Buy a raffle slot for a chance to win HIFU");
  assert.equal(raffleProgress(RAFFLE, 1500)?.fraction, 0.5);
});

test("bubble label", () => {
  assert.equal(chanceToWinText(RAFFLE), "Chance to win HIFU");
  const more = { prizes: [...RAFFLE.prizes, { id: "b", name: "B" }, { id: "c", name: "C" }] };
  assert.equal(chanceToWinText(more), "Chance to win HIFU + 2 more prizes");
});

test("who may buy slots", () => {
  assert.equal(slotsAllowed(RAFFLE, false), true);
  assert.equal(slotsAllowed({ ...RAFFLE, slotSales: "with_order" }, false), false);
  assert.equal(slotsAllowed({ ...RAFFLE, slotSales: "with_order" }, true), true);
  assert.equal(slotsAllowed({ ...RAFFLE, slotSales: "off" }, true), false);
  assert.equal(clampSlots(25), 20);
  assert.equal(clampSlots(-1), 0);
});

test("how-to-join list and entries line", () => {
  assert.deepEqual(howToJoin({ ...RAFFLE, slotSales: "with_order" }, peso), [
    "1 entry for every ₱3,000 you spend in one order.",
    "Buy extra raffle slots for ₱350 each. Add slots in your cart with any order.",
  ]);
  assert.equal(quoteEntriesText("Raffle Promo", { earned: 1, bought: 2 }), "3 entries in Raffle Promo. They count once your order is confirmed.");
  assert.equal(quoteEntriesText("Raffle Promo", { earned: 0, bought: 0 }), null);
});

test("product spend leaves the slot line out", () => {
  assert.equal(productSpend([{ name: "BPC", qty: 2, price: 1000, productId: "p" }, { name: "Raffle slot", qty: 3, price: 350 }]), 2000);
});

test("slots persist beside the cart lines", () => {
  assert.equal(parseStoredSlots(serializeCart([], 3)), 3);
  assert.equal(parseStoredSlots(serializeCart([{ productId: "p", qty: 1 }])), 0);
  assert.equal(parseStoredSlots("[]"), 0);
  assert.equal(parseStoredSlots("nope"), 0);
});

const CHECKOUT = {
  couriers: [{ id: "jnt", name: "J&T", needsLocation: true }],
  shippingLocations: [{ id: "luzon", courierId: "jnt", name: "Luzon", fee: 150 }],
  paymentMethods: [{ id: "gcash", name: "GCash" }],
  requireProofOfPayment: false,
  customerNoteEnabled: false,
} as unknown as ShopCheckoutConfig;
const QUOTE = { adminFee: null, paymentFee: null, discount: null } as unknown as ShopQuote;

test("slots ride the quote and order only when > 0", () => {
  const lines = [{ productId: "p", qty: 1 }];
  assert.equal("raffleSlots" in quoteRequest(lines, null), false);
  assert.equal(quoteRequest(lines, null, undefined, 2).raffleSlots, 2);
  const f = { ...emptyForm({ name: "A" }), courierId: "jnt", locationId: "luzon", paymentMethodId: "gcash", address: "1 St", city: "QC" };
  assert.equal("raffleSlots" in orderRequest("id", lines, f, CHECKOUT, QUOTE), false);
  assert.equal(orderRequest("id", lines, f, CHECKOUT, QUOTE, false, 2).raffleSlots, 2);
});

test("a slots-only order skips courier and address", () => {
  assert.equal(isSlotOnly([], 1), true);
  assert.equal(isSlotOnly([], 0), false);
  const f = { ...emptyForm({ name: "A" }), courierId: "jnt", locationId: "luzon", paymentMethodId: "gcash", address: "1 St", city: "QC" };
  const q = quoteRequest([], f, undefined, 1);
  assert.equal(q.courier, undefined);
  assert.equal(q.shipping, undefined);
  const o = orderRequest("id", [], f, CHECKOUT, QUOTE, false, 1);
  assert.equal(o.courier, "");
  assert.deepEqual(o.lines, []);
  assert.equal(o.shipping.address, "");
  const bare = { ...emptyForm({ name: "A" }), paymentMethodId: "gcash" };
  assert.equal(checkoutError(bare, CHECKOUT, false, true), null, "no courier/address needed");
  assert.equal(checkoutError({ ...bare, paymentMethodId: "" }, CHECKOUT, false, true), "Please choose a payment method.");
  assert.equal(checkoutError(bare, CHECKOUT), "Please choose a courier.", "product orders unchanged");
});

test("slot cap: old servers and 0 mean no limit", () => {
  assert.equal(slotAvailability(RAFFLE), null, "fields absent");
  assert.equal(slotAvailability({ totalSlots: 0, slotsLeft: null }), null);
  assert.equal(slotAvailability({ totalSlots: 250, slotsLeft: null }), null, "no live count, no meter");
  assert.equal(maxSlotsFor(RAFFLE), RAFFLE_MAX_SLOTS);
  assert.equal(slotsSoldOut(RAFFLE), false);
});

test("slot cap: stepper max is min(20, slots left)", () => {
  assert.deepEqual(slotAvailability({ totalSlots: 250, slotsLeft: 183 }), { total: 250, left: 183 });
  assert.equal(maxSlotsFor({ totalSlots: 250, slotsLeft: 183 }), 20);
  assert.equal(maxSlotsFor({ totalSlots: 250, slotsLeft: 7 }), 7);
  assert.equal(maxSlotsFor({ totalSlots: 250, slotsLeft: 0 }), 0);
  assert.equal(maxSlotsFor({ totalSlots: 250, slotsLeft: -3 }), 0, "never negative");
  assert.equal(slotsSoldOut({ totalSlots: 250, slotsLeft: 0 }), true);
});

test("slot cap meter copy", () => {
  assert.deepEqual(slotsMeter({ total: 250, left: 183 }), {
    headline: "Only 250 slots available",
    status: "183 slots left",
    taken: 67,
    fraction: 67 / 250,
  });
  assert.equal(slotsMeter({ total: 250, left: 1 }).status, "1 slot left");
  assert.equal(slotsMeter({ total: 250, left: 0 }).status, "All slots are taken");
  assert.equal(slotsMeter({ total: 250, left: 0 }).fraction, 1);
  assert.equal(slotsMeter({ total: 1500, left: 1200 }).headline, "Only 1,500 slots available");
});

test("too many saved slots: warning and fix", () => {
  assert.deepEqual(slotsOverText(5), { message: "Only 5 raffle slots are left.", action: "Change to 5" });
  assert.deepEqual(slotsOverText(1), { message: "Only 1 raffle slot is left.", action: "Change to 1" });
  assert.deepEqual(slotsOverText(0), { message: "All raffle slots are taken.", action: "Remove slots" });
});

test("rules: the server's list, else the fallback", () => {
  assert.deepEqual(raffleRulesFor(RAFFLE), [...FALLBACK_RAFFLE_RULES]);
  assert.deepEqual(raffleRulesFor({ rulesList: [] }), [...FALLBACK_RAFFLE_RULES]);
  assert.deepEqual(raffleRulesFor({ rulesList: ["  ", ""] }), [...FALLBACK_RAFFLE_RULES]);
  assert.deepEqual(raffleRulesFor({ rulesList: [" Only 250 slots are available. ", "Rule two"] }), ["Only 250 slots are available.", "Rule two"]);
  assert.deepEqual(FALLBACK_RAFFLE_RULES, [
    "Your entries count once the store confirms your order. A cancelled order loses its entries.",
    "Winners are drawn at random from confirmed entries and announced by the store.",
    "Once the raffle is drawn, we will contact you through the email and contact number on your order to let you know if you won or not.",
  ]);
});

test("carousel photos: main then extras, per prize, blanks skipped", () => {
  const r = {
    prizes: [
      { id: "a", name: "HIFU", image: "https://x/hifu.jpg", images: ["https://x/hifu-2.jpg", "  ", "https://x/hifu-3.jpg"] },
      { id: "b", name: "Facial", image: "", images: ["https://x/facial.jpg"] },
      { id: "c", name: "Gift card" },
    ],
  };
  assert.deepEqual(rafflePhotos(r), [
    { uri: "https://x/hifu.jpg", prize: "HIFU" },
    { uri: "https://x/hifu-2.jpg", prize: "HIFU" },
    { uri: "https://x/hifu-3.jpg", prize: "HIFU" },
    { uri: "https://x/facial.jpg", prize: "Facial" },
  ]);
});

test("carousel photos: older servers send no images", () => {
  assert.deepEqual(rafflePhotos(RAFFLE), [{ uri: "https://ik.imagekit.io/x/hifu.jpg", prize: "HIFU" }]);
  assert.deepEqual(rafflePhotos({ prizes: [] }), []);
});

test("prize names line", () => {
  const two = { prizes: [{ id: "a", name: "HIFU" }, { id: "b", name: "Facial" }] };
  assert.equal(prizeNamesLine(two, true), "Prizes: HIFU · Facial");
  assert.equal(prizeNamesLine(RAFFLE, true), null, "one prize: no line");
  assert.equal(prizeNamesLine(two, false), "🎁 HIFU · Facial");
  assert.equal(prizeNamesLine({ prizes: [{ id: "a", name: "HIFU" }] }, false), "🎁 HIFU");
});

console.log(`\n${passed} passed`);
