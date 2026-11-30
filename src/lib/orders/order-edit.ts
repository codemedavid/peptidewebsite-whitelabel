// Admin edits to a customer's order — the PURE half, shared by the website
// editor (live preview), the server (lib/orders/order-edit.server.ts) and the
// tests (npm run test:order-edit).
//
// The admin sends the WHOLE edited line list:
//   • `{ index, qty, price? }` for a line the order already has — leaving one
//     out (or qty 0) removes it; price defaults to what the customer was charged;
//   • `{ productId, variation?, qty, price? }` for a new catalog line — price
//     defaults to the live catalog price (the checkout's own authoritativeItemPrice).
// Plus, optionally, the customer's contact details and the shipping address/fee.
//
// The owner IS the authority here (unlike checkout), so an explicit price is
// accepted — that's how a reseller or a goodwill discount gets keyed in. What
// this file guarantees is shape: whole quantities, sane money, known products,
// at least one line. Stock deltas are worked out here and applied by the server
// only when the order's stock is currently deducted.

import { authoritativeItemPrice, makeVariationEntry } from "@/storefront/checkout";
import { effectiveStock } from "@/lib/storefront/inventory";
import type { GroupBuyPriceScope } from "@/lib/storefront/two-ways";
import type { Order, OrderItem, Product } from "@/storefront/types";

export const ORDER_EDIT_MAX_QTY = 999;
export const ORDER_EDIT_MAX_LINES = 100;
export const ORDER_EDIT_MAX_PRICE = 10_000_000;

/** One line of the admin's edited list (already shape-checked). */
export type OrderEditLine = {
  index?: number;
  productId?: string;
  variation?: string;
  qty: number;
  price?: number;
};

export type OrderEditCustomer = { name: string; email: string; phone: string };

export type OrderEditShipping = {
  address: string;
  barangay: string;
  city: string;
  province: string;
  postal: string;
  country: string;
  fee: number;
};

export type OrderEditInput = {
  lines?: OrderEditLine[];
  customer?: OrderEditCustomer;
  shipping?: OrderEditShipping;
};

/**
 * How an order's LINES may be edited (contact + address are always editable):
 *   free     — any line, any price (this file's applyLineEdit);
 *   groupbuy — a round run on Bunuan/Ligwak stages: lines go through the round's
 *              own engine (kit counts, round lock), catalog price only;
 *   locked   — Ligwak already re-totaled the order; its lines are frozen.
 */
export type OrderEditMode = "free" | "groupbuy" | "locked";

/** A product (or one of its options) the admin can add to an order. */
export type EditOption = {
  key: string;
  productId: string;
  variation: string | null;
  name: string;
  price: number;
  /** null = not tracked (made to order). */
  stock: number | null;
  image: string;
};

export type LineEditResult =
  | { ok: true; items: OrderItem[]; changed: boolean; restock: OrderItem[]; deduct: OrderItem[] }
  | { ok: false; error: string };

export type ParseResult = { ok: true; input: OrderEditInput } | { ok: false; error: string };

export const optionKey = (productId: string, variation: string | null | undefined): string =>
  `${productId}::${variation ?? ""}`;

/** A group-buy order's new lines price at the group-buy price, like its cart did. */
export function editPriceScope(order: Pick<Order, "groupBuyId">): GroupBuyPriceScope | null {
  return order.groupBuyId ? { coversAll: true, productIds: [] } : null;
}

/** Ligwak re-totaled this order — its total no longer comes from its lines. */
export function linesLockedReason(order: Pick<Order, "adjustedTotal">): string | null {
  return order.adjustedTotal != null
    ? "This group-buy order was re-totaled by Ligwak, so its items can't change here. Press Recalculate on the round first."
    : null;
}

const roundMoney = (n: number) => Math.round(n * 100) / 100;

function cleanPrice(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > ORDER_EDIT_MAX_PRICE) return null;
  return roundMoney(n);
}

const isQty = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= ORDER_EDIT_MAX_QTY;

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function parseLine(raw: unknown): OrderEditLine | string {
  if (!raw || typeof raw !== "object") return "Each item needs a quantity.";
  const x = raw as Record<string, unknown>;
  if (!isQty(x.qty)) return `Quantities must be whole numbers from 0 to ${ORDER_EDIT_MAX_QTY}.`;
  const price = cleanPrice(x.price);
  if (price === null) return "Prices must be a number of 0 or more.";
  const base = { qty: x.qty, ...(price !== undefined ? { price } : {}) };
  if (x.index !== undefined && x.index !== null) {
    if (typeof x.index !== "number" || !Number.isInteger(x.index) || x.index < 0) return "That item isn't on this order.";
    return { index: x.index, ...base };
  }
  const productId = text(x.productId, 64);
  if (!productId) return "Pick a product for each new item.";
  const variation = text(x.variation, 80);
  return { productId, ...(variation ? { variation } : {}), ...base };
}

function parseCustomer(raw: unknown): OrderEditCustomer | string {
  if (!raw || typeof raw !== "object") return "Customer details are missing.";
  const x = raw as Record<string, unknown>;
  const name = text(x.name, 200);
  if (!name) return "The customer's name can't be empty.";
  return { name, email: text(x.email, 200), phone: text(x.phone, 60) };
}

function parseShipping(raw: unknown): OrderEditShipping | string {
  if (!raw || typeof raw !== "object") return "Shipping details are missing.";
  const x = raw as Record<string, unknown>;
  const fee = cleanPrice(x.fee ?? 0);
  if (fee === null) return "The shipping fee must be a number of 0 or more.";
  return {
    address: text(x.address, 400),
    barangay: text(x.barangay, 120),
    city: text(x.city, 120),
    province: text(x.province, 120),
    postal: text(x.postal, 40),
    country: text(x.country, 120),
    fee: fee ?? 0,
  };
}

/** Shape-check an untrusted edit payload (website action body / app request). */
export function parseOrderEdit(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Nothing to save." };
  const x = raw as Record<string, unknown>;
  const input: OrderEditInput = {};
  if (x.lines !== undefined) {
    if (!Array.isArray(x.lines) || x.lines.length > ORDER_EDIT_MAX_LINES) {
      return { ok: false, error: `An order can hold up to ${ORDER_EDIT_MAX_LINES} items.` };
    }
    const lines: OrderEditLine[] = [];
    for (const l of x.lines) {
      const parsed = parseLine(l);
      if (typeof parsed === "string") return { ok: false, error: parsed };
      lines.push(parsed);
    }
    input.lines = lines;
  }
  if (x.customer !== undefined) {
    const c = parseCustomer(x.customer);
    if (typeof c === "string") return { ok: false, error: c };
    input.customer = c;
  }
  if (x.shipping !== undefined) {
    const s = parseShipping(x.shipping);
    if (typeof s === "string") return { ok: false, error: s };
    input.shipping = s;
  }
  if (!input.lines && !input.customer && !input.shipping) return { ok: false, error: "Nothing to save." };
  return { ok: true, input };
}

/** Every product / option the admin can add, priced like the cart would. */
export function editOptions(products: readonly Product[], scope: GroupBuyPriceScope | null): EditOption[] {
  const catalog = products as Product[];
  const stockOf = (p: Product, variation?: string) => {
    const n = effectiveStock(p, variation);
    return Number.isFinite(n) ? n : null;
  };
  return products.flatMap((p): EditOption[] => {
    const variations = p.variations ?? [];
    if (variations.length === 0) {
      const price = authoritativeItemPrice({ productId: p.id, name: p.name, qty: 1 }, catalog, scope) ?? p.price;
      return [{ key: optionKey(p.id, null), productId: p.id, variation: null, name: p.name, price, stock: stockOf(p), image: p.image ?? "" }];
    }
    return variations.map((v) => {
      const price =
        authoritativeItemPrice({ productId: p.id, name: p.name, qty: 1, variation: v.name }, catalog, scope) ?? v.price;
      return {
        key: optionKey(p.id, v.name),
        productId: p.id,
        variation: v.name,
        name: makeVariationEntry(p, v).name,
        price,
        stock: stockOf(p, v.name),
        image: p.image ?? "",
      };
    });
  });
}

/** The units a line's stock move covers (what survived any Ligwak cancel). */
const stockUnits = (item: OrderItem) => item.qty - (item.cancelledQty ?? 0);

/** A bare line for a stock move — product link + quantity, no stamps. */
const moveLine = (item: OrderItem, qty: number): OrderItem => ({
  name: item.name,
  qty,
  price: item.price,
  ...(item.productId ? { productId: item.productId } : {}),
  ...(item.variation ? { variation: item.variation } : {}),
});

function readRefs(lines: readonly OrderEditLine[], count: number): Map<number, OrderEditLine> | string {
  const refs = new Map<number, OrderEditLine>();
  for (const line of lines) {
    if (line.index === undefined) continue;
    if (line.index >= count) return "That item isn't on this order anymore. Reload and try again.";
    if (refs.has(line.index)) return "An item appears twice in the edit.";
    refs.set(line.index, line);
  }
  return refs;
}

type Kept = { item: OrderItem; changed: boolean; restock: OrderItem | null; deduct: OrderItem | null };

function keepLine(item: OrderItem, ref: OrderEditLine): Kept {
  const price = ref.price ?? item.price;
  const qtyChanged = ref.qty !== item.qty;
  const changed = qtyChanged || price !== item.price;
  const delta = ref.qty - item.qty;
  return {
    item: changed
      ? {
          ...item,
          qty: ref.qty,
          price,
          changedByStore: true,
          ...(qtyChanged ? { originalQty: item.originalQty ?? item.qty } : {}),
        }
      : item,
    changed,
    restock: delta < 0 ? moveLine(item, Math.min(-delta, stockUnits(item))) : null,
    deduct: delta > 0 ? moveLine(item, delta) : null,
  };
}

function newLine(
  line: OrderEditLine,
  catalog: readonly Product[],
  scope: GroupBuyPriceScope | null,
  now: string,
): { ok: true; item: OrderItem } | { ok: false; error: string } {
  if (line.qty < 1) return { ok: false, error: `New items need a quantity from 1 to ${ORDER_EDIT_MAX_QTY}.` };
  const product = catalog.find((p) => p.id === line.productId);
  if (!product) return { ok: false, error: "That product isn't in your catalog anymore." };
  const variations = product.variations ?? [];
  const variation = line.variation ? variations.find((v) => v.name === line.variation) : undefined;
  if (line.variation && !variation) return { ok: false, error: `${product.name} has no "${line.variation}" option.` };
  if (!line.variation && variations.length > 0) return { ok: false, error: `Pick an option for ${product.name}.` };
  const price =
    line.price ??
    authoritativeItemPrice(
      { productId: product.id, name: product.name, qty: line.qty, variation: variation?.name },
      catalog as Product[],
      scope,
    );
  if (price == null) return { ok: false, error: `Enter a price for ${product.name}.` };
  return {
    ok: true,
    item: {
      name: variation ? makeVariationEntry(product, variation).name : product.name,
      qty: line.qty,
      price,
      productId: product.id,
      ...(variation ? { variation: variation.name } : {}),
      placedAt: now,
      addedBy: "store",
      changedByStore: true,
    },
  };
}

/**
 * Apply the admin's edited line list to an order's current lines. Returns the
 * new lines plus the stock that WOULD move (the server applies it only when the
 * order's stock is currently deducted).
 */
export function applyLineEdit(
  current: readonly OrderItem[],
  lines: readonly OrderEditLine[],
  catalog: readonly Product[],
  opts: { scope: GroupBuyPriceScope | null; now: string },
): LineEditResult {
  if (lines.length > ORDER_EDIT_MAX_LINES) return { ok: false, error: `An order can hold up to ${ORDER_EDIT_MAX_LINES} items.` };
  const refs = readRefs(lines, current.length);
  if (typeof refs === "string") return { ok: false, error: refs };

  const items: OrderItem[] = [];
  const restock: OrderItem[] = [];
  const deduct: OrderItem[] = [];
  let changed = false;
  current.forEach((item, i) => {
    const ref = refs.get(i);
    if (!ref || ref.qty === 0) {
      changed = true;
      if (stockUnits(item) > 0) restock.push(moveLine(item, stockUnits(item)));
      return;
    }
    const kept = keepLine(item, ref);
    items.push(kept.item);
    if (kept.changed) changed = true;
    if (kept.restock && kept.restock.qty > 0) restock.push(kept.restock);
    if (kept.deduct) deduct.push(kept.deduct);
  });
  for (const line of lines) {
    if (line.index !== undefined) continue;
    const added = newLine(line, catalog, opts.scope, opts.now);
    if (!added.ok) return added;
    items.push(added.item);
    deduct.push(moveLine(added.item, added.item.qty));
    changed = true;
  }
  if (items.length === 0) return { ok: false, error: "An order needs at least one item. Cancel the order instead." };
  if (items.length > ORDER_EDIT_MAX_LINES) return { ok: false, error: `An order can hold up to ${ORDER_EDIT_MAX_LINES} items.` };
  return { ok: true, items, changed, restock, deduct };
}

/** Whether an edited line list differs from the order's lines at all (no pricing). */
export function lineListChanged(current: readonly OrderItem[], lines: readonly OrderEditLine[]): boolean {
  if (lines.some((l) => l.index === undefined)) return true;
  const qtyByIndex = new Map(lines.map((l) => [l.index as number, l.qty]));
  return current.some((item, i) => (qtyByIndex.get(i) ?? 0) !== item.qty) || [...qtyByIndex.keys()].some((i) => i >= current.length);
}

/** The customer JSON with the admin's contact edits; every other field kept. */
export function applyCustomerEdit(customer: Order["customer"], patch: OrderEditCustomer): Order["customer"] {
  return { ...customer, name: patch.name, email: patch.email, phone: patch.phone };
}

/** The shipping JSON with the admin's address/fee edits (region, locationId kept). */
export function applyShippingEdit(shipping: Order["shipping"], patch: OrderEditShipping): Order["shipping"] {
  return { ...shipping, ...patch };
}

const sameCustomer = (a: Order["customer"], b: OrderEditCustomer) =>
  (a.name ?? "") === b.name && (a.email ?? "") === b.email && (a.phone ?? "") === b.phone;

const sameShipping = (a: Order["shipping"], b: OrderEditShipping) =>
  (Object.keys(b) as (keyof OrderEditShipping)[]).every((k) =>
    k === "fee" ? (a.fee || 0) === b.fee : (a[k] ?? "") === b[k],
  );

export type EditedOrder = {
  order: Order;
  linesChanged: boolean;
  detailsChanged: boolean;
  restock: OrderItem[];
  deduct: OrderItem[];
};

/**
 * The whole edit applied to an order — lines (free mode only), contact and
 * address. Used by the server's free-mode save, the demo store and the
 * website's live preview, so all three agree on the result.
 */
export function applyOrderEdit(
  order: Order,
  input: OrderEditInput,
  catalog: readonly Product[],
  now: string,
): { ok: true; result: EditedOrder } | { ok: false; error: string } {
  let next: Order = order;
  let linesChanged = false;
  let restock: OrderItem[] = [];
  let deduct: OrderItem[] = [];
  if (input.lines) {
    const lines = applyLineEdit(order.items, input.lines, catalog, { scope: editPriceScope(order), now });
    if (!lines.ok) return lines;
    const locked = linesLockedReason(order);
    if (lines.changed && locked) return { ok: false, error: locked };
    if (lines.changed) {
      next = { ...next, items: lines.items };
      linesChanged = true;
      restock = lines.restock;
      deduct = lines.deduct;
    }
  }
  let detailsChanged = false;
  if (input.customer && !sameCustomer(order.customer, input.customer)) {
    next = { ...next, customer: applyCustomerEdit(order.customer, input.customer) };
    detailsChanged = true;
  }
  if (input.shipping && !sameShipping(order.shipping, input.shipping)) {
    next = { ...next, shipping: applyShippingEdit(order.shipping, input.shipping) };
    detailsChanged = true;
  }
  return { ok: true, result: { order: next, linesChanged, detailsChanged, restock, deduct } };
}
