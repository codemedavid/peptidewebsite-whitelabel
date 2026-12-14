// Fills the editable order message (order-message-template.ts) from a STORED
// order. Every amount comes from the same OrderConfirmation view the customer is
// reading on screen, so the message, the page and the seller's records carry the
// same numbers by construction. Pure: npm run test:order-message.

import type { ContactChannel } from "@/storefront/types";
import { CONTACT_CHANNEL_META, instagramDmUrl } from "@/lib/storefront/contact-channels";
import type { ConfirmationOrder, OrderConfirmation } from "@/lib/storefront/order-confirmation";
import { renderTemplate, type OrderMessageConfig } from "@/lib/storefront/order-message-template";

/** The store settings the message quotes. Structural, so the storefront's own
 *  types and the editor's sample both satisfy it without a cast. */
export type OrderMessageContext = {
  storeName: string;
  couriers: readonly { name: string; noLocation?: boolean }[];
  shippingLocations: readonly { id: string; code?: string; name: string; price?: number }[];
  paymentMethods: readonly { name: string; number: string; account: string }[];
  /** The chat app this message is going to. */
  channel?: ContactChannel | null;
};

/** The stored order, plus the fields the confirmation view doesn't carry. */
export type OrderMessageOrder = ConfirmationOrder & {
  customer: { whatsapp?: string; whatsappName?: string; needle?: string };
  shipping: { locationId?: string; country?: string };
};

/** Stores run on Philippine time, whatever the customer's phone is set to. */
const STORE_TIME_ZONE = "Asia/Manila";

const formatWhen = (iso: string, options: Intl.DateTimeFormatOptions): string => {
  const when = new Date(iso);
  if (!iso || Number.isNaN(when.getTime())) return "";
  // Newer browsers put a narrow no-break space before AM/PM; chats show it oddly.
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: STORE_TIME_ZONE })
    .format(when)
    .replace(/[  ]/g, " ");
};

/** A link (or number / address) a person can read, unlike the deep links behind
 *  the checkout buttons, which carry the whole message. */
export function contactLink(channel: ContactChannel): string {
  const dest = channel.destination.trim();
  const handle = dest.replace(/^@/, "");
  const digits = dest.replace(/[^\d]/g, "");
  switch (channel.type) {
    case "whatsapp":
      return `https://wa.me/${digits}`;
    case "telegram":
      return /^\+?[\d\s().-]+$/.test(handle) ? `https://t.me/+${digits}` : `https://t.me/${handle}`;
    case "messenger":
      return `https://m.me/${handle}`;
    case "instagram":
      return instagramDmUrl(dest);
    case "viber":
    case "gmail":
      return dest;
  }
}

/** "Lalamove — Same Day (Metro Manila)" → "Lalamove". */
const shortCourier = (name: string): string => name.split(/\s+[—–-]\s+|\s*\(/)[0]?.trim() || name;

/** Buyers often type "Brgy." themselves; without it "Brgy. {barangay}" is safe. */
const bareBarangay = (v: string): string => v.trim().replace(/^(?:brgy\b\.?|barangay\b)\s*/i, "");

type Shipping = { fee: string; area: string; pending: boolean };

/**
 * What to say about shipping. "Not known yet" is only a courier the store marks
 * as having no set fee (Lalamove and other riders). A listed area at zero was
 * waived, so it is Free; an area with no price, or no courier, says nothing.
 */
function describeShipping(
  order: OrderMessageOrder,
  view: OrderConfirmation,
  ctx: OrderMessageContext,
  config: OrderMessageConfig,
  money: (n: number) => string,
): Shipping {
  const location = ctx.shippingLocations.find((l) => l.id === order.shipping.locationId);
  const area = location ? location.code?.trim() || location.name : "";
  if (view.totals.shipping > 0) return { fee: money(view.totals.shipping), area, pending: false };
  if (location) return { fee: location.price === undefined ? "" : "Free", area: location.price === undefined ? "" : area, pending: false };
  const hasNoSetFee = ctx.couriers.some((c) => c.noLocation === true && c.name.trim() === order.courier?.trim());
  return hasNoSetFee ? { fee: config.pending, area, pending: true } : { fee: "", area: "", pending: false };
}

/** The finished message for one order and one chat app. */
export function composeOrderMessage(
  config: OrderMessageConfig,
  view: OrderConfirmation,
  order: OrderMessageOrder,
  ctx: OrderMessageContext,
): string {
  const { totals } = view;
  // Whole amounts stay short (₱2,699); anything with centavos shows both digits.
  const money = (n: number) => {
    const digits = Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2;
    return `${view.currency}${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  };
  const charged = (n: number) => (n > 0 ? money(n) : "");
  const clean = (v: string | undefined) => (v ?? "").trim();
  const shipping = describeShipping(order, view, ctx, config, money);
  const method = ctx.paymentMethods.find((m) => m.name === order.paymentMethod);

  const items = view.items
    .map((item) => {
      const option = item.variation.trim();
      return renderTemplate(config.item, {
        // Placement already bakes the option into the name; add it only if not.
        item_name: option && !item.name.includes(option) ? `${item.name} (${option})` : item.name,
        item_qty: String(item.qty),
        item_price: money(item.unitPrice),
        item_total: money(item.lineTotal),
        item_purity: item.purity,
      });
    })
    .join(config.itemGap ? "\n\n" : "\n");

  return renderTemplate(config.body, {
    store_name: ctx.storeName,
    order_number: view.reference,
    order_date: formatWhen(view.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    order_time: formatWhen(view.date, { hour: "numeric", minute: "2-digit" }),
    items,
    customer_note: view.note,
    needle: clean(order.customer.needle),
    name: clean(order.customer.name),
    phone: clean(order.customer.phone),
    email: clean(order.customer.email),
    whatsapp: clean(order.customer.whatsapp),
    whatsapp_name: clean(order.customer.whatsappName),
    address: clean(order.shipping.address),
    barangay: bareBarangay(order.shipping.barangay ?? ""),
    city: clean(order.shipping.city),
    province: clean(order.shipping.province),
    postal: clean(order.shipping.postal),
    country: clean(order.shipping.country),
    courier: clean(order.courier),
    courier_short: shortCourier(clean(order.courier)),
    shipping_area: shipping.area,
    product_total: money(totals.subtotal),
    discount: charged(totals.discount),
    discount_code: totals.discount > 0 ? totals.discountCode : "",
    shipping_fee: shipping.fee,
    admin_fee: charged(totals.fee),
    admin_fee_label: totals.fee > 0 ? totals.feeLabel || "Fee" : "",
    payment_fee: charged(totals.paymentFee),
    payment_fee_label: totals.paymentFee > 0 ? totals.paymentFeeLabel || "Processing fee" : "",
    grand_total: shipping.pending ? config.pending : money(totals.total),
    total_before_shipping: money(Math.max(0, totals.total - totals.shipping)),
    payment_method: clean(order.paymentMethod),
    payment_account: clean(method?.number),
    payment_account_name: clean(method?.account),
    contact_method: ctx.channel ? (CONTACT_CHANNEL_META.find((m) => m.type === ctx.channel?.type)?.label ?? "") : "",
    contact_link: ctx.channel ? contactLink(ctx.channel) : "",
  });
}
