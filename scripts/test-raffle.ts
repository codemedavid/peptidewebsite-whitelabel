/**
 * Self-contained test for the raffle promo rules
 * (src/lib/storefront/raffle.ts + raffle-draw.ts). No DB, no Next.
 *
 *   npm run test:raffle
 */

import assert from "node:assert";

import {
  EMPTY_RAFFLE,
  RAFFLE_MAX_SLOTS_PER_ORDER,
  chanceToWinText,
  isRaffleLive,
  normalizeOrderRaffle,
  normalizeRafflePromo,
  raffleNudgeText,
  rafflePhase,
  raffleProblem,
  raffleProgress,
  raffleSlotLine,
  slotsAllowed,
  splitRaffleLines,
  ticketsEarned,
  raffleForOrder,
  raffleRules,
  raffleSlotsLeft,
  rafflePhotos,
  type RafflePromo,
} from "../src/lib/storefront/raffle";
import {
  buildRaffleEntries,
  normalizeRaffleDraws,
  pickWinner,
  raffleEntriesCsv,
  raffleEntriesTaken,
  raffleTotals,
  type RaffleOrderRow,
} from "../src/lib/storefront/raffle-draw";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e instanceof Error ? e.message : e}`);
  }
}

const START = "2026-12-11T12:00:00.000Z";
const END = "2027-02-01T00:00:00.000Z";
const LIVE_NOW = Date.parse("2026-12-20T00:00:00.000Z");
const peso = (n: number) => `₱${n.toLocaleString("en-PH")}`;

const promo = (over: Partial<RafflePromo> = {}): RafflePromo =>
  normalizeRafflePromo({
    id: "r1",
    enabled: true,
    title: "Holiday Raffle",
    startsAt: START,
    endsAt: END,
    prizes: [{ id: "p1", name: "HIFU", image: "https://ik.imagekit.io/x/hifu.jpg" }],
    ticketEvery: 3000,
    slotPrice: 350,
    slotSales: "standalone",
    ...over,
  });

console.log("config");

check("absent config → empty, switched off", () => {
  assert.deepEqual(normalizeRafflePromo(undefined), EMPTY_RAFFLE);
  assert.equal(rafflePhase(normalizeRafflePromo(null), true, LIVE_NOW), "off");
});

check("junk coerced: unsafe image dropped, nameless prize dropped, end before start cleared", () => {
  const p = normalizeRafflePromo({
    id: "r 1!",
    enabled: true,
    startsAt: END,
    endsAt: START,
    prizes: [{ name: "  HIFU  ", image: "javascript:alert(1)" }, { name: "" }],
    ticketEvery: "-5",
    slotPrice: "350.555",
    slotSales: "weird",
  });
  assert.equal(p.id, "r1");
  assert.equal(p.endsAt, "");
  assert.deepEqual(p.prizes, [{ id: "prize1", name: "HIFU" }]);
  assert.equal(p.ticketEvery, 0);
  assert.equal(p.slotPrice, 350.56);
  assert.equal(p.slotSales, "off");
});

check("no slot price → slot sales forced off", () => {
  assert.equal(promo({ slotPrice: 0 }).slotSales, "off");
});

check("problems block an unusable 'on' raffle", () => {
  assert.equal(raffleProblem(promo()), null);
  assert.match(raffleProblem(promo({ endsAt: "" })) ?? "", /starts and ends/);
  assert.match(raffleProblem(promo({ prizes: [] })) ?? "", /prize/);
  assert.match(raffleProblem(promo({ ticketEvery: 0, slotSales: "off" })) ?? "", /nobody can join/);
  assert.equal(raffleProblem(promo({ enabled: false, prizes: [] })), null);
});

console.log("phase");

check("upcoming → live → ended against the clock", () => {
  const p = promo();
  assert.equal(rafflePhase(p, true, Date.parse(START) - 1), "upcoming");
  assert.equal(rafflePhase(p, true, Date.parse(START)), "live");
  assert.equal(rafflePhase(p, true, Date.parse(END)), "ended");
});

check("no grant, switched off or no id → off", () => {
  assert.equal(isRaffleLive(promo(), false, LIVE_NOW), false);
  assert.equal(isRaffleLive(promo({ enabled: false }), true, LIVE_NOW), false);
  assert.equal(isRaffleLive(promo({ id: "" }), true, LIVE_NOW), false);
  assert.equal(isRaffleLive(promo(), true, LIVE_NOW), true);
});

console.log("earning");

check("1 ticket per every ₱3,000", () => {
  const p = promo();
  assert.equal(ticketsEarned(p, 2999.99), 0);
  assert.equal(ticketsEarned(p, 3000), 1);
  assert.equal(ticketsEarned(p, 5999), 1);
  assert.equal(ticketsEarned(p, 9500), 3);
  assert.equal(ticketsEarned(p, 2999.9999999), 1, "float noise rounds to the cent");
});

check("spend-per-ticket 0 earns nothing and has no progress", () => {
  assert.equal(ticketsEarned(promo({ ticketEvery: 0 }), 50_000), 0);
  assert.equal(raffleProgress(promo({ ticketEvery: 0 }), 50_000), null);
});

check("progress counts toward the NEXT ticket", () => {
  assert.deepEqual(raffleProgress(promo(), 2350), { earned: 0, toNext: 650, fraction: 1 - 650 / 3000 });
  assert.deepEqual(raffleProgress(promo(), 3000), { earned: 1, toNext: 3000, fraction: 0 });
  assert.deepEqual(raffleProgress(promo(), 7500), { earned: 2, toNext: 1500, fraction: 0.5 });
});

check("nudge copy", () => {
  const p = promo();
  assert.equal(raffleNudgeText(p, raffleProgress(p, 2350), peso), "Add ₱650 more for a chance to win HIFU");
  assert.equal(
    raffleNudgeText(p, raffleProgress(p, 3000), peso),
    "You earned 1 raffle entry. Add ₱3,000 more for another",
  );
  assert.equal(
    raffleNudgeText(promo({ ticketEvery: 0 }), null, peso),
    "Buy a raffle slot for a chance to win HIFU",
  );
});

check("bubble copy", () => {
  assert.equal(chanceToWinText(promo()), "Chance to win HIFU");
  assert.equal(
    chanceToWinText(promo({ prizes: [{ id: "a", name: "HIFU" }, { id: "b", name: "iPhone" }] })),
    "Chance to win HIFU + 1 more prize",
  );
  assert.equal(chanceToWinText({ prizes: [] }), "Join the raffle");
});

console.log("slots");

check("who may buy slots", () => {
  assert.equal(slotsAllowed(promo({ slotSales: "standalone" }), false), true);
  assert.equal(slotsAllowed(promo({ slotSales: "with_order" }), false), false);
  assert.equal(slotsAllowed(promo({ slotSales: "with_order" }), true), true);
  assert.equal(slotsAllowed(promo({ slotSales: "off" }), true), false);
});

check("slot lines split off products; qty clamped; junk ignored", () => {
  const items = [
    { name: "BPC", qty: 2, price: 1500 },
    { name: "Raffle slot", qty: 3, price: 1, raffleSlot: true },
    { name: "Raffle slot", qty: 999, price: 1, raffleSlot: true },
    { name: "Not a slot", qty: 1, price: 5, raffleSlot: "true" },
  ];
  const { products, slots } = splitRaffleLines(items);
  assert.equal(products.length, 2);
  assert.equal(slots, RAFFLE_MAX_SLOTS_PER_ORDER);
  assert.equal(items.length, 4, "input not mutated");
});

check("server slot line carries the CONFIG price, never the client's", () => {
  assert.deepEqual(raffleSlotLine(promo(), 2), { name: "Raffle slot", qty: 2, price: 350, raffleSlot: true });
});

check("order stamp normalizes; zero-ticket stamp is null", () => {
  assert.deepEqual(normalizeOrderRaffle({ raffleId: "r1", title: "X", earned: 2, bought: "1" }), {
    raffleId: "r1",
    title: "X",
    earned: 2,
    bought: 1,
  });
  assert.equal(normalizeOrderRaffle({ raffleId: "r1", earned: 0, bought: 0 }), null);
  assert.equal(normalizeOrderRaffle("nope"), null);
});

console.log("placement");

check("live raffle stamps earned + bought and prices slots from config", () => {
  const r = raffleForOrder(promo(), true, 6500, 2, LIVE_NOW);
  assert.ok(!("error" in r));
  if ("error" in r) return;
  assert.deepEqual(r.stamp, { raffleId: "r1", title: "Holiday Raffle", earned: 2, bought: 2 });
  assert.deepEqual(r.slotLine, { name: "Raffle slot", qty: 2, price: 350, raffleSlot: true });
});

check("below the minimum, no slots → no stamp", () => {
  assert.deepEqual(raffleForOrder(promo(), true, 1000, 0, LIVE_NOW), { slotLine: null, stamp: null });
});

check("slots refused when the raffle is not live or not granted", () => {
  assert.ok("error" in raffleForOrder(promo(), true, 0, 1, Date.parse(END)));
  assert.ok("error" in raffleForOrder(promo(), false, 0, 1, LIVE_NOW));
});

check("no grant/ended → spend earns nothing, order still places", () => {
  assert.deepEqual(raffleForOrder(promo(), false, 9000, 0, LIVE_NOW), { slotLine: null, stamp: null });
});

check("with_order slots need products; standalone doesn't", () => {
  assert.ok("error" in raffleForOrder(promo({ slotSales: "with_order" }), true, 0, 1, LIVE_NOW));
  const ok = raffleForOrder(promo({ slotSales: "with_order" }), true, 500, 1, LIVE_NOW);
  assert.ok(!("error" in ok));
  const solo = raffleForOrder(promo(), true, 0, 1, LIVE_NOW);
  assert.ok(!("error" in solo) && solo.stamp?.bought === 1 && solo.stamp.earned === 0);
});

console.log("entries + draw");

const row = (o: Partial<RaffleOrderRow> & { id: string }): RaffleOrderRow => ({
  orderNumber: o.id.toUpperCase(),
  status: "confirmed",
  createdAt: "2026-12-12T00:00:00.000Z",
  customerName: `Buyer ${o.id}`,
  phone: `0917${o.id}`,
  email: "",
  raffle: { raffleId: "r1", title: "Holiday", earned: 1, bought: 0 },
  ...o,
});

const rows: RaffleOrderRow[] = [
  row({ id: "b", createdAt: "2026-12-13T00:00:00.000Z", raffle: { raffleId: "r1", earned: 2, bought: 1 } }),
  row({ id: "a", createdAt: "2026-12-12T00:00:00.000Z" }),
  row({ id: "c", status: "new" }),
  row({ id: "d", status: "cancelled" }),
  row({ id: "e", raffle: { raffleId: "OLD", earned: 5, bought: 0 } }),
  row({ id: "f", raffle: null }),
];

check("entries: this raffle only, cancelled dropped, numbered by placement", () => {
  const e = buildRaffleEntries(rows, "r1");
  assert.deepEqual(
    e.map((x) => [x.orderId, x.counted, x.firstTicket, x.lastTicket]),
    [
      ["a", true, 1, 1],
      ["c", false, 0, 0],
      ["b", true, 2, 4],
    ],
  );
  assert.deepEqual(raffleTotals(e), { counted: 4, pending: 1, buyers: 2 });
});

check("draw is weighted by tickets and reports the export's ticket number", () => {
  const e = buildRaffleEntries(rows, "r1");
  assert.equal(pickWinner(e, () => 0)?.entry.orderId, "a");
  const pick = pickWinner(e, () => 2);
  assert.equal(pick?.entry.orderId, "b");
  assert.equal(pick?.ticketNo, 3);
  assert.equal(pick?.totalTickets, 4);
});

check("earlier winners are excluded; empty pool and bad random → null", () => {
  const e = buildRaffleEntries(rows, "r1");
  assert.equal(pickWinner(e, () => 0, ["a"])?.entry.orderId, "b");
  assert.equal(pickWinner(e, () => 0, ["a", "b"]), null);
  assert.equal(pickWinner(e, () => 99), null);
});

check("draw history normalizes and drops junk", () => {
  const d = normalizeRaffleDraws([
    { id: "d1", raffleId: "r1", orderId: "a", ticketNo: "3", prizeName: "HIFU" },
    { id: "", raffleId: "r1", orderId: "a" },
    "junk",
  ]);
  assert.equal(d.length, 1);
  assert.equal(d[0].ticketNo, 3);
});

check("CSV quotes cells and neutralises formulas", () => {
  const csv = raffleEntriesCsv(
    buildRaffleEntries([row({ id: "a", customerName: '=HYPERLINK("x")' })], "r1"),
  );
  const [head, line] = csv.split("\n");
  assert.match(head, /"Ticket numbers"/);
  assert.match(line, /"'=HYPERLINK\(""x""\)"/);
  assert.match(line, /"#1"$/);
});

console.log("slot cap + rules");

check("slot cap: junk coerced, 0 = no limit", () => {
  assert.equal(promo({ totalSlots: "250" as unknown as number }).totalSlots, 250);
  assert.equal(promo({ totalSlots: -4 }).totalSlots, 0);
  assert.equal(raffleSlotsLeft(promo(), 999), null);
  assert.equal(raffleSlotsLeft(promo({ totalSlots: 250 }), 70), 180);
  assert.equal(raffleSlotsLeft(promo({ totalSlots: 250 }), 400), 0);
});

check("buying more slots than are left is refused, never trimmed", () => {
  const p = promo({ totalSlots: 250 });
  const res = raffleForOrder(p, true, 0, 3, LIVE_NOW, 248);
  assert.ok("error" in res && /Only 2 raffle slots are left/.test(res.error));
  const full = raffleForOrder(p, true, 0, 1, LIVE_NOW, 250);
  assert.ok("error" in full && /All raffle slots are taken/.test(full.error));
  const ok = raffleForOrder(p, true, 0, 2, LIVE_NOW, 248);
  assert.ok(!("error" in ok) && ok.stamp?.bought === 2);
});

check("free entries fill only what is left after bought slots", () => {
  const p = promo({ totalSlots: 250, ticketEvery: 5499 });
  const res = raffleForOrder(p, true, 5499 * 3, 1, LIVE_NOW, 247);
  assert.ok(!("error" in res));
  assert.deepEqual(res.stamp && { earned: res.stamp.earned, bought: res.stamp.bought }, { earned: 2, bought: 1 });
  const none = raffleForOrder(p, true, 5499 * 3, 0, LIVE_NOW, 250);
  assert.ok(!("error" in none) && none.stamp === null);
});

check("entries taken: every non-cancelled order of THIS raffle, pending included", () => {
  const rows = [
    { status: "pending", raffle: { raffleId: "r1", title: "x", earned: 1, bought: 2 } },
    { status: "confirmed", raffle: { raffleId: "r1", title: "x", earned: 0, bought: 1 } },
    { status: "cancelled", raffle: { raffleId: "r1", title: "x", earned: 5, bought: 5 } },
    { status: "confirmed", raffle: { raffleId: "old", title: "x", earned: 9, bought: 0 } },
  ];
  assert.equal(raffleEntriesTaken(rows, "r1"), 4);
});

check("rules: defaults promise the refund when capped; owner lines win", () => {
  const capped = raffleRules(promo({ totalSlots: 250 }));
  assert.ok(capped.some((r) => /Only 250 slots/.test(r)));
  assert.ok(capped.some((r) => /fully refunded/.test(r)));
  assert.ok(capped.some((r) => /open more slots/.test(r)));
  assert.ok(capped.some((r) => /^Free slots .* not refunded/.test(r)));
  assert.ok(!raffleRules(promo()).some((r) => /refunded/.test(r)));
  assert.deepEqual(raffleRules(promo({ rules: " Rule A \n\n Rule B " })), ["Rule A", "Rule B"]);
});

check("rules: defaults always promise contact by email + number, win or lose", () => {
  for (const totalSlots of [0, 250]) {
    const last = raffleRules(promo({ totalSlots })).at(-1) ?? "";
    assert.match(last, /email and contact number/);
    assert.match(last, /won or not/);
  }
});

check("prize photos: extras kept in order, unsafe/duplicate dropped, carousel order", () => {
  const p = promo({
    prizes: [
      { id: "a", name: "HIFU", image: "https://x/1.jpg", images: ["https://x/2.jpg", "javascript:alert(1)", "https://x/1.jpg", "https://x/3.jpg"] },
      { id: "b", name: "Facial", images: ["https://x/4.jpg"] },
    ],
  });
  assert.deepEqual(p.prizes[0].images, ["https://x/2.jpg", "https://x/3.jpg"]);
  assert.equal(p.prizes[1].image, "https://x/4.jpg");
  assert.equal(p.prizes[1].images, undefined);
  assert.deepEqual(rafflePhotos(p).map((x) => x.src.slice(-5)), ["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
  assert.equal(rafflePhotos(p)[3].prizeName, "Facial");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
