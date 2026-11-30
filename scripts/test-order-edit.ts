/**
 * Admin order editor — the pure rules shared by the website and the app.
 *
 *   src/lib/orders/order-edit.ts
 *     parseOrderEdit   — shape-checks the untrusted payload
 *     applyLineEdit    — add / change / remove lines + the stock they move
 *     applyOrderEdit   — lines + customer + address, Ligwak lock
 *     editOptions      — what can be added, priced like the cart
 *
 *   npm run test:order-edit
 */

import assert from "node:assert";
import type { Order, OrderItem, Product } from "../src/storefront/types";
import { applyLineEdit, applyOrderEdit, editOptions, lineListChanged, parseOrderEdit } from "../src/lib/orders/order-edit";
import { computeOrderTotals } from "../src/storefront/admin/order-detail";

const NOW = "2026-11-30T12:00:00.000Z";
let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const catalog = [
  { id: "p1", name: "BPC-157", price: 1500, stock: 10, variations: [] },
  {
    id: "p2",
    name: "Tirzepatide",
    price: 3000,
    stock: 5,
    variations: [
      { name: "10mg", price: 3000 },
      { name: "20mg", price: 5000 },
    ],
  },
] as unknown as Product[];

const items: OrderItem[] = [
  { name: "BPC-157", qty: 2, price: 1500, productId: "p1" },
  { name: "Tirzepatide · 10mg", qty: 1, price: 3000, productId: "p2", variation: "10mg" },
];

const order = {
  id: "o1",
  status: "confirmed",
  paymentStatus: "paid",
  paymentMethod: "GCash",
  date: NOW,
  customer: { name: "Ana", email: "ana@example.com", phone: "0917", contactMethod: "Messenger" },
  shipping: { address: "1 Main", barangay: "B", city: "C", province: "P", postal: "1000", country: "PH", region: "NCR", fee: 150 },
  courier: "",
  trackingNumber: "",
  shippingNote: "",
  items,
  discount: { code: "X", label: "X", amount: 100 },
} as unknown as Order;

const opts = { scope: null, now: NOW };

console.log("order-edit");

test("unchanged list is not a change and moves no stock", () => {
  const r = applyLineEdit(items, [{ index: 0, qty: 2 }, { index: 1, qty: 1 }], catalog, opts);
  assert.ok(r.ok);
  assert.equal(r.changed, false);
  assert.deepEqual(r.restock, []);
  assert.deepEqual(r.deduct, []);
});

test("raising qty deducts the difference; zero removes + restocks", () => {
  const r = applyLineEdit(items, [{ index: 0, qty: 5 }, { index: 1, qty: 0 }], catalog, opts);
  assert.ok(r.ok);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].qty, 5);
  assert.equal(r.items[0].originalQty, 2);
  assert.equal(r.items[0].changedByStore, true);
  assert.deepEqual(r.deduct.map((x) => [x.productId, x.qty]), [["p1", 3]]);
  assert.deepEqual(r.restock.map((x) => [x.productId, x.variation, x.qty]), [["p2", "10mg", 1]]);
});

test("lowering qty restocks the difference", () => {
  const r = applyLineEdit(items, [{ index: 0, qty: 1 }, { index: 1, qty: 1 }], catalog, opts);
  assert.ok(r.ok);
  assert.deepEqual(r.restock.map((x) => [x.productId, x.qty]), [["p1", 1]]);
  assert.deepEqual(r.deduct, []);
});

test("leaving a line out removes it", () => {
  const r = applyLineEdit(items, [{ index: 1, qty: 1 }], catalog, opts);
  assert.ok(r.ok);
  assert.deepEqual(r.items.map((x) => x.name), ["Tirzepatide · 10mg"]);
  assert.deepEqual(r.restock.map((x) => x.qty), [2]);
});

test("new line is priced from the catalog and stamped as store-added", () => {
  const r = applyLineEdit(items, [{ index: 0, qty: 2 }, { index: 1, qty: 1 }, { productId: "p2", variation: "20mg", qty: 2 }], catalog, opts);
  assert.ok(r.ok);
  const added = r.items[2];
  assert.equal(added.name, "Tirzepatide · 20mg");
  assert.equal(added.price, 5000);
  assert.equal(added.addedBy, "store");
  assert.equal(added.placedAt, NOW);
  assert.deepEqual(r.deduct.map((x) => [x.variation, x.qty]), [["20mg", 2]]);
});

test("an explicit price overrides (kept and new lines)", () => {
  const r = applyLineEdit(items, [{ index: 0, qty: 2, price: 1200 }, { productId: "p1", qty: 1, price: 0 }], catalog, opts);
  assert.ok(r.ok);
  assert.equal(r.items[0].price, 1200);
  assert.equal(r.items[0].originalQty, undefined, "price-only change keeps no originalQty");
  assert.equal(r.items[1].price, 0);
});

test("rejects: unknown product, missing option, empty order, bad/duplicate index", () => {
  const bad = (lines: Parameters<typeof applyLineEdit>[1]) => assert.equal(applyLineEdit(items, lines, catalog, opts).ok, false);
  bad([{ productId: "nope", qty: 1 }]);
  bad([{ index: 0, qty: 1 }, { productId: "p2", qty: 1 }]);
  bad([]);
  bad([{ index: 7, qty: 1 }]);
  bad([{ index: 0, qty: 1 }, { index: 0, qty: 2 }]);
});

test("parseOrderEdit validates shape", () => {
  assert.equal(parseOrderEdit(null).ok, false);
  assert.equal(parseOrderEdit({}).ok, false);
  assert.equal(parseOrderEdit({ lines: [{ index: 0, qty: 1.5 }] }).ok, false);
  assert.equal(parseOrderEdit({ lines: [{ index: 0, qty: 1, price: -1 }] }).ok, false);
  assert.equal(parseOrderEdit({ customer: { name: "  " } }).ok, false);
  const ok = parseOrderEdit({ lines: [{ index: 0, qty: 3, price: "99.999" }], shipping: { city: " Cebu ", fee: 200 } });
  assert.ok(ok.ok);
  assert.equal(ok.input.lines?.[0].price, 100);
  assert.equal(ok.input.shipping?.city, "Cebu");
});

test("applyOrderEdit: contact + address + fee change, totals follow, input not mutated", () => {
  const r = applyOrderEdit(
    order,
    {
      lines: [{ index: 0, qty: 1 }, { index: 1, qty: 1 }],
      customer: { name: "Ana Cruz", email: "ana@example.com", phone: "0918" },
      shipping: { address: "2 Side", barangay: "B", city: "C", province: "P", postal: "1000", country: "PH", fee: 0 },
    },
    catalog,
    NOW,
  );
  assert.ok(r.ok);
  assert.equal(r.result.linesChanged, true);
  assert.equal(r.result.detailsChanged, true);
  assert.equal(r.result.order.customer.contactMethod, "Messenger");
  assert.equal(r.result.order.shipping.region, "NCR");
  assert.equal(computeOrderTotals(r.result.order).total, 4400); // 1500 + 3000 − 100 + 0
  assert.equal(order.items[0].qty, 2);
  assert.equal(order.customer.name, "Ana");
});

test("applyOrderEdit: Ligwak-totaled order locks lines, not contact", () => {
  const locked = { ...order, adjustedTotal: 1000 } as Order;
  assert.equal(applyOrderEdit(locked, { lines: [{ index: 0, qty: 9 }, { index: 1, qty: 1 }] }, catalog, NOW).ok, false);
  assert.ok(applyOrderEdit(locked, { customer: { name: "Ana C", email: "", phone: "" } }, catalog, NOW).ok);
});

test("editOptions lists one entry per variation with cart prices", () => {
  assert.deepEqual(
    editOptions(catalog, null).map((o) => [o.name, o.price]),
    [["BPC-157", 1500], ["Tirzepatide · 10mg", 3000], ["Tirzepatide · 20mg", 5000]],
  );
});

test("lineListChanged spots qty changes, removals and additions only", () => {
  assert.equal(lineListChanged(items, [{ index: 0, qty: 2 }, { index: 1, qty: 1 }]), false);
  assert.equal(lineListChanged(items, [{ index: 0, qty: 2, price: 1 }, { index: 1, qty: 1 }]), false);
  assert.equal(lineListChanged(items, [{ index: 0, qty: 3 }, { index: 1, qty: 1 }]), true);
  assert.equal(lineListChanged(items, [{ index: 0, qty: 2 }]), true);
  assert.equal(lineListChanged(items, [{ index: 0, qty: 2 }, { index: 1, qty: 1 }, { productId: "p1", qty: 1 }]), true);
});

console.log(`\n${passed} passed`);
