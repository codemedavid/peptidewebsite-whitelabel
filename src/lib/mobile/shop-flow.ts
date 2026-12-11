import "server-only";

import { placeStorefrontOrderAction, quoteStorefrontOrderAction } from "@/actions/orders";
import { getTenantContext } from "@/lib/tenant/context";
import { gbPaymentModeFor } from "@/lib/storefront/gb-payment-mode";
import { getEntitlements } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { autoVoucherCode, shopPromoContext, shopQuotePromo, type ShopPromoContext } from "./shop-promo";
import type { ApiErrorCode } from "./contract";
import type { OrderItem } from "@/storefront/types";
import { RAFFLE_SLOT_NAME, clampSlots } from "@/lib/storefront/raffle";
import type { ShopOrder, ShopQuote } from "./shop-contract";
import { readCheckoutConfig } from "./shop-checkout";
import { asShopper, type ShopStore } from "./shop";
import {
  buildOrderDraft,
  buildOrderItems,
  cleanProofUrl,
  parseLines,
  resolvePaymentMethod,
  resolveShipping,
  toShopOrder,
  type ShippingChoice,
} from "./shop-orders";

/**
 * POST /shop/quote and POST /shop/orders: validate the app's request, build the
 * website's Order payload (shop-orders.ts) and run the website's own action in
 * the shopper scope. Every price/fee/stock/promo rule is the action's; this
 * layer only adds what the website enforces in the browser (a courier and
 * location picked, an active payment method, the proof upload).
 */

type Row = Record<string, unknown>;
export type FlowResult<T> = { ok: true; data: T } | { ok: false; code: ApiErrorCode; message: string };

const invalid = (message: string): FlowResult<never> => ({ ok: false, code: "invalid_input", message });
const text = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});

async function checkoutFor(tenantId: string) {
  const { branding } = await getTenantContext(tenantId);
  return readCheckoutConfig((branding?.config ?? {}) as Row, false);
}

/** Raffle slots ride as one flagged line; placement drops it and re-adds its
 *  own at the configured price (orders.ts stampRaffle), so price 0 is fine.
 *  Only app builds that know the raffle send `raffleSlots`. */
const raffleSlotItem = (qty: number): OrderItem => ({ name: RAFFLE_SLOT_NAME, qty, price: 0, raffleSlot: true });

async function itemsFor(store: ShopStore, rawLines: unknown, rawSlots: unknown) {
  const slots = clampSlots(rawSlots);
  const noLines = !Array.isArray(rawLines) || rawLines.length === 0;
  // A raffle-slots-only cart: no products to build (placement decides whether
  // the store sells slots on their own).
  if (noLines && slots > 0) return { ok: true as const, items: [raffleSlotItem(slots)], slotOnly: true };
  const lines = parseLines(rawLines);
  if (!lines.ok) return lines;
  const built = await buildOrderItems(store.tenantId, lines.lines);
  if (!built.ok) return built;
  return { ok: true as const, items: slots > 0 ? [...built.items, raffleSlotItem(slots)] : built.items, slotOnly: false };
}

export async function quoteShopOrder(store: ShopStore, body: Row): Promise<FlowResult<ShopQuote>> {
  const items = await itemsFor(store, body.lines, body.raffleSlots);
  if (!items.ok) return invalid(items.message);
  const checkout = await checkoutFor(store.tenantId);
  const shipping = resolveShipping(checkout, items.slotOnly ? "" : body.courier, items.slotOnly ? "" : obj(body.shipping).locationId, false);
  if ("ok" in shipping) return invalid(shipping.message);

  // An unknown method is just "no QR PH fee" for a quote; placement refuses it.
  const paymentMethod = resolvePaymentMethod(checkout, body.paymentMethod) ?? "";
  const run = (promoCode: string) =>
    asShopper(store, () =>
      quoteStorefrontOrderAction(
        buildOrderDraft({
          id: "",
          items: items.items,
          shipping,
          paymentMethod,
          paymentProof: null,
          paidUpfront: false,
          promoCode,
          customer: { name: "", email: "", phone: "" },
          customerNote: "",
          shown: null,
        }),
      ),
    );

  const typed = text(body.promoCode, 64);
  const first = await run(typed);
  if ("error" in first) return invalid(first.error);
  return { ok: true, data: await withPromoEngine(store.tenantId, first.quote, typed, run, body.autoVoucher === true) };
}

async function promoContextFor(tenantId: string): Promise<ShopPromoContext> {
  const [{ branding }, entitlements] = await Promise.all([getTenantContext(tenantId), getEntitlements(tenantId)]);
  return shopPromoContext((branding?.config ?? {}) as Row, {
    ladder: entitlements.has(FEATURES.STORE_VOUCHER_LADDER),
    freeShipping: entitlements.has(FEATURES.STORE_FREE_SHIPPING_THRESHOLD),
    campaign: entitlements.has(FEATURES.STORE_SALE_CAMPAIGN),
  });
}

/**
 * The website cart's promo engine on a quote: the best "Show in cart" voucher
 * applied when the shopper typed no code (re-quoted, so the website's own
 * stampDiscount prices it), plus the ladder rungs and the free-shipping bar.
 * A failed re-quote keeps the plain quote — the shopper is never shown a
 * saving the order wouldn't honour.
 */
async function withPromoEngine(
  tenantId: string,
  quote: ShopQuote,
  typed: string,
  run: (code: string) => ReturnType<typeof quoteStorefrontOrderAction>,
  /** Only clients that send the code back at placement (ShopQuoteRequest.autoVoucher). */
  autoVoucher: boolean,
): Promise<ShopQuote> {
  const ctx = await promoContextFor(tenantId);
  let priced = quote;
  let autoApplied = false;
  const auto = autoVoucher ? autoVoucherCode(ctx, quote.subtotal, typed) : null;
  if (auto) {
    const again = await run(auto);
    if ("quote" in again && again.quote.discount) {
      priced = again.quote;
      autoApplied = true;
    }
  }
  const extras = shopQuotePromo(ctx, priced.subtotal, priced.discount?.code ?? null);
  return {
    ...priced,
    ...(extras.vouchers.length > 0 ? { vouchers: extras.vouchers } : {}),
    freeShipping: extras.freeShipping,
    ...(autoApplied ? { autoApplied: true } : {}),
  };
}

/**
 * Will placement treat this cart as a pay-after-close group-buy order? Only
 * pay-after-close stores (gb-payment-mode.ts) pay for the answer, and the answer is the
 * action's own (the quote runs the same validateLiveOrder placement does).
 */
async function isInvoiceCart(store: ShopStore, items: OrderItem[], shipping: ShippingChoice): Promise<boolean> {
  const { branding } = await getTenantContext(store.tenantId);
  if (gbPaymentModeFor(branding?.config) !== "pay_later") return false;
  const draft = buildOrderDraft({
    id: "",
    items,
    shipping,
    paymentMethod: "",
    paymentProof: null,
    paidUpfront: false,
    promoCode: "",
    customer: { name: "", email: "", phone: "" },
    customerNote: "",
    shown: null,
  });
  const quoted = await asShopper(store, () => quoteStorefrontOrderAction(draft));
  return "quote" in quoted && !!quoted.quote.invoice;
}

function readShown(raw: unknown): { adminFee: number; paymentFee: number } | null {
  const s = obj(raw);
  const a = Number(s.adminFee);
  const p = Number(s.paymentFee);
  return Number.isFinite(a) && Number.isFinite(p) && a >= 0 && p >= 0 ? { adminFee: a, paymentFee: p } : null;
}

type Contact = { name: string; email: string; phone: string };

function contactFor(store: ShopStore, raw: unknown): Contact {
  const c = obj(raw);
  const me = store.customer!.customer;
  return {
    name: text(c.name) || me.name,
    email: text(c.email) || me.email,
    phone: text(c.phone, 60) || me.phone,
  };
}

/** What the website's checkout form requires before its button enables. */
function checkoutError(contact: Contact, address: Row, slotOnly: boolean): string | null {
  if (!contact.name) return "Please enter your name.";
  // A raffle-slots-only order ships nothing.
  if (slotOnly) return null;
  if (!text(address.address) || !text(address.city)) return "Please enter your delivery address.";
  return null;
}

export async function placeShopOrder(store: ShopStore, body: Row): Promise<FlowResult<ShopOrder>> {
  const id = text(body.id, 64);
  if (!id) return invalid("Missing order id.");
  const items = await itemsFor(store, body.lines, body.raffleSlots);
  if (!items.ok) return invalid(items.message);

  const checkout = await checkoutFor(store.tenantId);
  const address = obj(body.shipping);
  const shipping = items.slotOnly
    ? resolveShipping(checkout, "", "", false)
    : resolveShipping(checkout, body.courier, address.locationId, true);
  if ("ok" in shipping) return invalid(shipping.message);
  // A pay-after-close group-buy cart is paid on the invoice sent at close:
  // no method, no proof now (the action stamps it unpaid either way).
  const payLater = await isInvoiceCart(store, items.items, shipping as ShippingChoice);
  const paymentMethod = payLater ? "" : resolvePaymentMethod(checkout, body.paymentMethod);
  if (paymentMethod === null) return invalid("Please choose a payment method.");
  const paidUpfront = !payLater && checkout.paymentMethods.length > 0;
  const paymentProof = payLater ? null : cleanProofUrl(body.paymentProof);
  if (paidUpfront && checkout.requireProofOfPayment && !paymentProof) {
    return invalid("Please upload your proof of payment.");
  }
  const contact = contactFor(store, body.customer);
  const formError = checkoutError(contact, address, items.slotOnly);
  if (formError) return invalid(formError);

  const draft = buildOrderDraft({
    id,
    items: items.items,
    shipping: { ...(shipping as ShippingChoice), address },
    paymentMethod,
    paymentProof,
    paidUpfront,
    promoCode: text(body.promoCode, 64),
    customer: contact,
    customerNote: typeof body.customerNote === "string" ? body.customerNote : "",
    shown: readShown(body.shown),
  });
  const result = await asShopper(store, () => placeStorefrontOrderAction(draft));
  return "error" in result ? invalid(result.error) : { ok: true, data: toShopOrder(result.order) };
}
