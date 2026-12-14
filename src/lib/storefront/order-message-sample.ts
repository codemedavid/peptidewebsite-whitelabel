// The made-up order behind the preview in Tenant Settings → Order message. It
// borrows the store's REAL couriers, areas, accounts and currency, and goes
// through the same composer as a live order, so what the operator sees is what
// the store will receive. Pure.

import type { ContactChannel } from "@/storefront/types";
import { buildOrderConfirmation, formatOrderMessage } from "@/lib/storefront/order-confirmation";
import { composeOrderMessage, type OrderMessageContext, type OrderMessageOrder } from "@/lib/storefront/order-message";
import { hasCustomOrderMessage, type OrderMessageConfig } from "@/lib/storefront/order-message-template";

export type OrderMessageSampleStore = Pick<
  OrderMessageContext,
  "couriers" | "shippingLocations" | "paymentMethods"
> & { currency: string };

/** "fee" = a courier with a set rate; "pending" = a rider priced later. */
export type SampleShipping = "fee" | "pending";

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const activeRows = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : []).filter(
    (r): r is Record<string, unknown> => !!r && typeof r === "object" && (r as { active?: unknown }).active !== false,
  );

/** Only the fields the preview prints, read out of branding.config. */
export function readSampleStore(config: Record<string, unknown>): OrderMessageSampleStore {
  return {
    currency: str(config.currency) || "₱",
    couriers: activeRows(config.couriers).map((c) => ({ name: str(c.name), noLocation: c.noLocation === true })),
    shippingLocations: activeRows(config.shippingLocations).map((l) => ({
      id: str(l.id),
      code: str(l.code),
      name: str(l.name),
      ...(typeof l.price === "number" ? { price: l.price } : {}),
    })),
    paymentMethods: activeRows(config.paymentMethods)
      .filter((m) => m.paidAccess !== true)
      .map((m) => ({ name: str(m.name), number: str(m.number), account: str(m.account) })),
  };
}

const ratedCourier = (s: OrderMessageSampleStore) => s.couriers.find((c) => !c.noLocation);
const ratedArea = (s: OrderMessageSampleStore) => s.shippingLocations.find((l) => (l.price ?? 0) > 0);
const riderCourier = (s: OrderMessageSampleStore) => s.couriers.find((c) => c.noLocation);

/** The shipping cases this store can actually produce. */
export function sampleShippingOptions(store: OrderMessageSampleStore): SampleShipping[] {
  return [
    ...(ratedCourier(store) && ratedArea(store) ? (["fee"] as const) : []),
    ...(riderCourier(store) ? (["pending"] as const) : []),
  ];
}

const CATALOG = [
  { id: "sample-1", name: "Tirzepatide 30mg", purity: "99%" },
  { id: "sample-2", name: "3ml syringe" },
];

function sampleOrder(store: OrderMessageSampleStore, orderNumber: string, shipping?: SampleShipping): OrderMessageOrder {
  const area = shipping === "fee" ? ratedArea(store) : undefined;
  const courier = shipping === "fee" ? ratedCourier(store) : shipping === "pending" ? riderCourier(store) : undefined;
  return {
    id: "sample",
    orderNumber,
    date: "2026-11-11T12:01:00.000Z",
    paymentMethod: store.paymentMethods[0]?.name ?? "",
    courier: courier?.name ?? "",
    customer: { name: "Maria Santos", email: "", phone: "0917 000 0000" },
    shipping: {
      address: "12 Sampaguita Street",
      barangay: "San Antonio",
      city: "Parañaque",
      province: "Metro Manila",
      postal: "1700",
      fee: area?.price ?? 0,
      ...(area ? { locationId: area.id } : {}),
    },
    items: [
      { productId: "sample-1", name: "Tirzepatide 30mg", qty: 1, price: 2699 },
      { productId: "sample-2", name: "3ml syringe", qty: 2, price: 10 },
    ],
    discount: { code: "SAVE10", label: "Discount", amount: 271.9 },
  };
}

export function previewOrderMessage(
  config: OrderMessageConfig,
  store: OrderMessageSampleStore,
  opts: { storeName: string; orderNumber: string; channel?: ContactChannel; shipping?: SampleShipping },
): string {
  const order = sampleOrder(store, opts.orderNumber, opts.shipping);
  const view = buildOrderConfirmation(order, CATALOG, { currency: store.currency });
  return hasCustomOrderMessage(config)
    ? composeOrderMessage(config, view, order, { ...store, storeName: opts.storeName, channel: opts.channel })
    : formatOrderMessage(view, { brandName: opts.storeName });
}
