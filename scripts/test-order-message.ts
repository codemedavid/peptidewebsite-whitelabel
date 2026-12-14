/**
 * Self-contained test for the editable order message
 * (src/lib/storefront/order-message-template.ts + order-message.ts). No DB, no Next.
 *
 *   npm run test:order-message
 */

import assert from "node:assert";

import { buildOrderConfirmation, type ConfirmationOrder } from "../src/lib/storefront/order-confirmation";
import { composeOrderMessage, type OrderMessageContext } from "../src/lib/storefront/order-message";
import {
  DETAILED_ORDER_MESSAGE,
  ORDER_MESSAGE_LIMITS,
  hasCustomOrderMessage,
  normalizeOrderMessage,
  renderTemplate,
  unknownTokens,
} from "../src/lib/storefront/order-message-template";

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

// The order in The Peppy Lab's own sample message (contact details invented).
const order: ConfirmationOrder & { shipping: { locationId?: string } } = {
  id: "o1",
  orderNumber: "TPL-1890",
  date: "2026-11-11T12:01:00.000Z",
  paymentMethod: "Bank Transfer BPI",
  courier: "Lalamove — Same Day (Metro Manila)",
  customer: { name: "Sample Buyer", email: "", phone: "09170000000" },
  shipping: {
    address: "Amaia Steps Sucat",
    barangay: "Brgy. San Antonio",
    city: "Paranaque",
    province: "Metro Manila",
    postal: "1100",
    fee: 0,
  },
  items: [
    { productId: "p1", name: "Tirzepatide 30mg", qty: 1, price: 2699 },
    { productId: "p2", name: "3ml syringe", qty: 1, price: 10 },
  ],
  discount: { code: "TPL11", label: "Discount", amount: 297.99 },
};
const catalog = [
  { id: "p1", name: "Tirzepatide 30mg", purity: "99%" },
  { id: "p2", name: "3ml syringe" },
];
const ctx: OrderMessageContext = {
  storeName: "The Peppy Lab",
  couriers: [
    { name: "J&T Express" },
    { name: "Lalamove — Same Day (Metro Manila)", noLocation: true },
  ],
  shippingLocations: [
    { id: "ncr", code: "NCR", name: "Metro Manila (NCR)", price: 80 },
    { id: "label", code: "PH", name: "Nationwide" },
  ],
  paymentMethods: [{ name: "Bank Transfer BPI", number: "0659702997", account: "The Peppy Lab" }],
  channel: { type: "telegram", enabled: true, destination: "anntpl" },
};
const compose = (o: typeof order = order, c = ctx, cfg = DETAILED_ORDER_MESSAGE) =>
  composeOrderMessage(cfg, buildOrderConfirmation(o, catalog, { currency: "₱" }), o, c);

console.log("order message");

check("the detailed message matches The Peppy Lab's sample, line for line", () => {
  assert.equal(
    compose(),
    `✨The Peppy Lab - NEW ORDER

📅 ORDER DATE & TIME
Wednesday, November 11, 2026 at 8:01 PM

🔖 ORDER NUMBER
TPL-1890

👤 CUSTOMER INFORMATION
Name: Sample Buyer
Phone: 09170000000

📦 SHIPPING ADDRESS
Amaia Steps Sucat
Brgy. San Antonio
Paranaque, Metro Manila 1100
Courier: Lalamove

🛒 ORDER DETAILS
• Tirzepatide 30mg x1 - ₱2,699
  Purity: 99%

• 3ml syringe x1 - ₱10

💰 PRICING
Product Total: ₱2,709
Discount (TPL11): -₱297.99
Shipping Fee: To be discussed
Grand Total: To be discussed

💳 PAYMENT METHOD
Bank Transfer BPI
Account: 0659702997

📸 PROOF OF PAYMENT
Please attach your payment screenshot when sending this message.

📱 CONTACT METHOD
Telegram: https://t.me/anntpl

📋 ORDER NUMBER: #TPL-1890

Please confirm this order. Thank you!`,
  );
});

check("a courier with a set fee shows the fee, its area and the real total", () => {
  const msg = compose({ ...order, courier: "J&T Express", shipping: { ...order.shipping, fee: 80, locationId: "ncr" } });
  assert.match(msg, /^Courier: J&T Express$/m);
  assert.match(msg, /^Shipping Fee: ₱80 \(NCR\)$/m);
  assert.match(msg, /^Grand Total: ₱2,491\.01$/m);
});

check("waived shipping reads Free, and the total is a number", () => {
  const msg = compose({ ...order, courier: "J&T Express", shipping: { ...order.shipping, fee: 0, locationId: "ncr" } });
  assert.match(msg, /^Shipping Fee: Free \(NCR\)$/m);
  assert.match(msg, /^Grand Total: ₱2,411\.01$/m);
});

check("a label-only area or no courier at all drops the shipping line", () => {
  const label = compose({ ...order, courier: "J&T Express", shipping: { ...order.shipping, fee: 0, locationId: "label" } });
  assert.doesNotMatch(label, /Shipping Fee/);
  assert.match(label, /^Grand Total: ₱2,411\.01$/m);
  assert.doesNotMatch(compose({ ...order, courier: "" }), /Shipping Fee|Courier:|To be discussed/);
});

check("no discount → no discount line; a discount without a code → no empty brackets", () => {
  assert.doesNotMatch(compose({ ...order, discount: null }), /Discount/);
  assert.match(compose({ ...order, discount: { label: "Promo", amount: 50 } }), /^Discount: -₱50$/m);
});

check("centavos always show two digits, whole amounts none", () => {
  assert.match(compose({ ...order, discount: { code: "X", label: "Discount", amount: 270.9 } }), /-₱270\.90$/m);
  assert.match(compose(), /^Product Total: ₱2,709$/m);
});

check("extra fees appear only when charged, so the lines always add up", () => {
  assert.doesNotMatch(compose(), /Service fee|Processing/);
  const msg = compose({
    ...order,
    adminFee: { label: "Service fee", amount: 20 },
    paymentFee: { label: "QR PH processing fee", amount: 5 },
  });
  assert.match(msg, /^Service fee: ₱20$/m);
  assert.match(msg, /^QR PH processing fee: ₱5$/m);
});

check("the buyer's note gets its own section, and no note leaves no heading", () => {
  assert.doesNotMatch(compose(), /CUSTOMER NOTE/);
  assert.match(compose({ ...order, customerNote: "Deliver after 5pm" }), /\n\n📝 CUSTOMER NOTE\nDeliver after 5pm\n\n/);
});

check("text typed by the buyer is never expanded as a placeholder", () => {
  const msg = compose({ ...order, customerNote: "{grand_total} $& {items}" });
  assert.ok(msg.includes("\n{grand_total} $& {items}\n"));
});

check("half-filled lines are tidied, all-blank lines and sections vanish", () => {
  const v = { city: "Pasig", province: "", postal: "1600", note: "" };
  assert.equal(renderTemplate("{city}, {province} {postal}", v), "Pasig, 1600");
  assert.equal(renderTemplate("Hi\n\nNOTE\n{note}\n\nBye", v), "Hi\n\nBye");
  assert.equal(renderTemplate("NOTE\n{note}\n{city}", v), "NOTE\nPasig");
  assert.equal(renderTemplate("  {city}", v), "  Pasig");
});

check("contact link follows the channel; WhatsApp and Gmail stay readable", () => {
  const link = (channel: OrderMessageContext["channel"]) =>
    composeOrderMessage(
      { ...DETAILED_ORDER_MESSAGE, body: "{contact_method}: {contact_link}" },
      buildOrderConfirmation(order, catalog, { currency: "₱" }),
      order,
      { ...ctx, channel },
    );
  assert.equal(link({ type: "whatsapp", enabled: true, destination: "+63 917 000 0000" }), "WhatsApp: https://wa.me/639170000000");
  assert.equal(link({ type: "gmail", enabled: true, destination: "a@b.co" }), "Gmail: a@b.co");
  assert.equal(link({ type: "viber", enabled: true, destination: "639170000000" }), "Viber: 639170000000");
});

check("normalize: absent → standard message; junk is capped and coerced", () => {
  assert.equal(hasCustomOrderMessage(normalizeOrderMessage(undefined)), false);
  assert.equal(hasCustomOrderMessage(normalizeOrderMessage({ body: "  \n " })), false);
  const n = normalizeOrderMessage({ body: "a\r\nb".padEnd(99999, "x"), item: 5, itemGap: "yes", pending: "" });
  assert.equal(n.body.length, ORDER_MESSAGE_LIMITS.body);
  assert.ok(!n.body.includes("\r"));
  assert.equal(n.item, DETAILED_ORDER_MESSAGE.item);
  assert.equal(n.itemGap, false);
  assert.equal(n.pending, "To be discussed");
  assert.deepEqual(normalizeOrderMessage(DETAILED_ORDER_MESSAGE), DETAILED_ORDER_MESSAGE);
});

check("a mistyped placeholder is reported, and stays visible in the message", () => {
  assert.deepEqual(unknownTokens("{ordernumber} {name} {items}", "body"), ["{ordernumber}"]);
  assert.deepEqual(unknownTokens("{item_name} {name}", "item"), ["{name}"]);
  assert.deepEqual(unknownTokens(DETAILED_ORDER_MESSAGE.body, "body"), []);
  assert.deepEqual(unknownTokens(DETAILED_ORDER_MESSAGE.item, "item"), []);
  assert.equal(renderTemplate("{oops}", {}), "{oops}");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
