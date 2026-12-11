"use server";

// Storefront orders — the DB write/read path behind manual checkout and the
// store admin's Orders screen. Two audiences, two gates:
//
//   • Checkout (uploadPaymentProofAction, placeStorefrontOrderAction) is PUBLIC:
//     the buyer is an anonymous customer, so the tenant is resolved from the
//     request host (never the client) and there's no admin session to check.
//   • The admin reads/mutations (list/update/delete) require a real
//     `sf_admin_session` for the current tenant, exactly like actions/products.
//
// Every DB call runs through withTenant(), so tenantId is stamped on creates and
// enforced on reads/writes (Layer 1) and the RLS policy on storefront_orders is
// the backstop (Layer 2). Proof of payment is uploaded to the tenant's ImageKit
// folder — never persisted as a base64 data URL. In demo mode (no DB / no
// ImageKit) the same operations round-trip against the file-backed demo store.

import { resolveNeedleForOrder } from "@/lib/storefront/needle-choice";
import { isMarket, marketCatalog, marketCurrencyCode, type Market } from "@/lib/storefront/markets";
import { applyMarketConfig, isDualMarket } from "@/lib/storefront/intl-market";
import type { Prisma } from "@prisma/client";
import { getTenantIdOrNull, getTenantSlug } from "@/lib/tenant/headers";
import { getTenantContext } from "@/lib/tenant/context";
import { prisma } from "@/lib/db/prisma";
import { requireStaffPermission } from "@/lib/auth/staff-guard";
import { withTenant } from "@/lib/db/tenant-client";
import { generateStorefrontOrderNumber } from "@/lib/orders/order-number";
import { normalizeCustomerNote } from "@/lib/orders/customer-note";
import {
  ACTIVE_ORDERS_WHERE,
  MAX_TRASH_IDS,
  TRASHED_ORDERS_WHERE,
  activeOrders,
  isTrashed,
  normalizeTrashScope,
  trashedOrders,
  type TrashScope,
} from "@/lib/orders/trash";
import { uploadTenantMedia } from "@/lib/imagekit/server";
import { classifyProofFile } from "@/lib/upload/image-file";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { revalidateOrders } from "@/lib/orders/order-cache";
import { loadOrderList } from "@/lib/orders/order-list-cache";
import {
  isDemoMode,
  getDemoBranding,
  getDemoProducts,
  getDemoStoreProducts,
  saveDemoStoreProducts,
  getDemoStoreOrders,
  addDemoStoreOrder,
  saveDemoStoreOrders,
  nextDemoOrderNumber,
} from "@/lib/demo/fixtures";
import {
  currencySymbolToIso,
  dbProductToStorefront,
  type DbProductRow as DbProductRowMap,
} from "@/lib/storefront/product-mapping";
import { effectiveStock, applyStockMoveToProducts } from "@/lib/storefront/inventory";
import { stripMadeToOrder } from "@/lib/storefront/made-to-order";
import { stampCampaignWindow, type CampaignWindow } from "@/lib/storefront/sale-campaign";
import { qualifiesForFreeShipping } from "@/lib/storefront/free-shipping";
import { resolvePromoEngine, type PromoEngineContext } from "@/lib/storefront/promo-engine.server";
import { applyRoundExclusions, unavailableLineViolation } from "@/lib/storefront/variation-availability";
import {
  activeAdminFee,
  ADMIN_FEE_LABEL_DEFAULT,
  ADMIN_FEE_LABEL_MAX,
  normalizeAdminFee,
} from "@/lib/storefront/admin-fee";
import { hasPaidAdminFeeInRound } from "@/lib/storefront/admin-fee-once";
import {
  checkoutRuleViolations,
  normalizeCheckoutRules,
} from "@/lib/storefront/checkout-rules";
import { groupBuyForOrder } from "@/lib/storefront/group-buy";
import { resolveGroupBuyCaps, loadGroupBuys, revalidateGroupBuys } from "@/lib/storefront/group-buy-server";
import { bunuanPrecheck, enforceBunuanCap, finishBunuanOrder, type BunuanScope } from "@/modules/bunuan/server/cap";
import { INVOICE_PAYMENT_METHOD, invoiceShippingFee, normalizeGroupBuyInvoice } from "@/lib/storefront/gb-invoice";
import { gbPaymentModeFor } from "@/lib/storefront/gb-payment-mode";
import { evaluateOnHandGate, type OnHandGateItem } from "@/lib/storefront/on-hand-gate";
import { stripResellerPricing } from "@/lib/storefront/reseller-gate";
import { resolveResellerCaps, type ResellerCapabilities } from "@/lib/storefront/reseller-caps";
import { orderWholesaleScope, type WholesaleScope } from "@/lib/storefront/wholesale";
import { resellerMoqViolation } from "@/lib/storefront/reseller-moq";
import {
  readResellerCredential,
  resolveWholesaleAccess,
} from "@/lib/storefront/reseller-access";
import { isResellerUnlocked } from "@/lib/auth/reseller-session";
import {
  groupBuyViolations,
  normalizeGroupBuyRules,
  ratioViolation,
  type RatioLine,
} from "@/lib/storefront/group-buy-rules";
import { hasFeature } from "@/lib/features/entitlements";
import { isBusinessExclusiveLocked, getTrialState } from "@/lib/trial/trial-info";
import { isTrialPaused } from "@/lib/trial/trial-state";
import { STORE_CLOSED_BLOCK_MESSAGE, isStoreClosed } from "@/lib/storefront/store-status";
import { FEATURES } from "@/lib/features/catalog";
import {
  isOrderStatus,
  cleanIdList,
  planStatusChange,
  type InventoryMove,
} from "@/lib/storefront/order-status";
import {
  planBulkStatusChange,
  bulkStatusFailureMessage,
  isTransactionTimeout,
  type BulkStatusChanged,
} from "@/lib/storefront/bulk-status";
import {
  applyOrderStockMovesBatched,
} from "@/lib/storefront/stock-move-db";
import {
  findPromoCode,
  normalizePromoCodes,
  promoCodeError,
  promoDiscountAmount,
  promoLabel,
} from "@/lib/storefront/promo";
import type { Order, OrderItem, OrderStatusEvent, Product } from "@/storefront/types";
import {
  effectiveShippingFee,
  orderHasFreeShippingProduct,
} from "@/storefront/checkout";
import type { GroupBuyPriceScope } from "@/lib/storefront/two-ways";
import { repriceOrderItems } from "@/lib/orders/reprice";
import { isStorefrontActionBlocked, STOREFRONT_BLOCKED_MESSAGE } from "@/lib/auth/storefront-blocked";
import { updateBrandingConfig } from "@/lib/tenant/branding-config-write";
import { isGroupBuyPreorder, twoWaysOrderViolation } from "@/lib/storefront/two-ways-cart";
import { isOnHandHidden, storedTwoWaysMode } from "@/lib/storefront/two-ways-mode";
import { groupBuyMoqViolation, type MoqLine } from "@/lib/storefront/gb-moq-kits";
import {
  activePaymentFee,
  normalizeOrderPaymentFee,
  paymentFeeBase,
  paymentFeeOvercharges,
} from "@/lib/storefront/payment-fee";
import { after } from "next/server";
import { capturePostHogEvent } from "@/lib/analytics/capture";
import { sendAdminOrderNotification } from "@/lib/analytics/admin-notify";
import { sendTelegramOrderAlert } from "@/lib/integrations/telegram-notify";
import {
  buildEmailBrand,
  buildOrderPlacedPayload,
  buildStatusChangedPayload,
} from "@/lib/analytics/events";
import { storefrontOrigin } from "@/lib/tenant/resolve";
// The row -> Order mapping layer, shared with the Telegram webhook through
// lib/orders/apply-status.ts. It used to live in this file, but a "use server"
// module can only export async actions, so nothing inside it could be reused.
import {
  str,
  num,
  normalizeItems,
  stockItems,
  normalizeOrderFee,
  normalizeOrderDiscount,
  normalizeStatusHistory,
  normalizeOrderInput,
  dbOrderToStorefront,
  type DbOrderRow,
} from "@/lib/orders/db-mapping";
import { applyOrderStatusChange } from "@/lib/orders/apply-status";
import { sendOrderUpdate } from "@/lib/community/order-bot.server";
import { notifyNewOrder } from "@/lib/mobile/push";
import { computeOrderTotals, itemCount } from "@/storefront/admin/order-detail";
import { toTrackedOrder, type TrackedOrder } from "@/lib/orders/tracked-order";
import { getSignedInCustomer } from "@/lib/auth/customer-session";
import { claimRewardInTx, resolveRewardCode, type RewardHold } from "@/lib/storefront/referrals.server";
import { settleReferrals } from "@/lib/storefront/referrals-ledger.server";
import { normalizeRafflePromo, raffleForOrder, splitRaffleLines } from "@/lib/storefront/raffle";
import { countRaffleEntriesTaken } from "@/lib/storefront/raffle-server";
import { paidRoundCheckoutGate } from "@/lib/storefront/gb-access.server";
import { currentAppShopperScope } from "@/lib/auth/app-shopper-scope";
import { stockMoveDb, applyOrderStockMove } from "@/lib/orders/stock-move-tx";
import { parseBuyerChannelInput, withBuyerChannel } from "@/lib/orders/buyer-contact";
import { applyOrderEdit, parseOrderEdit, type OrderEditMode } from "@/lib/orders/order-edit";
import { resolveOrderEditMode, saveOrderEdit } from "@/lib/orders/order-edit.server";

export type UploadProofResult = { url: string } | { error: string };
export type PlaceOrderResult = { ok: true; order: Order } | { error: string };
/** What placement WOULD charge — see quoteStorefrontOrderAction. */
export type OrderQuote = {
  items: OrderItem[];
  subtotal: number;
  shippingFee: number;
  courier: string;
  adminFee: { label: string; amount: number } | null;
  paymentFee: { label: string; amount: number } | null;
  discount: { code: string; label: string; amount: number } | null;
  total: number;
  /** Set when this is a pay-after-close group-buy order (no payment now; an
   *  `addOn` joins the customer's earlier order in the round, no second fee). */
  invoice: GroupBuyInvoiceStamp | null;
  /** Raffle tickets this order would carry (lib/storefront/raffle). */
  raffle: { earned: number; bought: number } | null;
};
export type GroupBuyInvoiceStamp = { addOn: boolean; roundName: string };
export type QuoteResult = { ok: true; quote: OrderQuote } | { error: string };
export type ListOrdersResult = { ok: true; orders: Order[] } | { error: string };
export type UpdateOrderResult = { ok: true; order: Order } | { error: string };
export type DeleteOrdersResult = { ok: true } | { error: string };
export type BulkUpdateStatusResult = { ok: true; changed: number } | { error: string };

const MAX_PROOF_BYTES = 10 * 1024 * 1024; // 10 MB

// ── Input hardening ─────────────────────────────────────────────────────────

/** Whether real ImageKit credentials are present (not blank / not placeholders). */
function imageKitConfigured(): boolean {
  const bad = (v?: string) => !v || v.trim() === "" || v.toLowerCase().includes("placeholder");
  return (
    !bad(process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY) &&
    !bad(process.env.IMAGEKIT_PRIVATE_KEY) &&
    !bad(process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT)
  );
}

// Inventory sync on status change (deduct on confirm / restock on cancel, never
// twice) is decided by inventoryMove/planStatusChange in lib/storefront/order-status.

/** The first line in the cart that asks for more than the product has in
 *  stock, as a customer-facing error — or null when the whole cart fits.
 *  Lines match by productId (stamped at checkout) or exact name; lines that
 *  match no product aren't stock-checked. Products inside the live round's
 *  scope (`gbScope`, from stampGroupBuy) are PRE-ORDERS — the supplier order
 *  is placed after the round closes — so they're exempt, mirroring the cart
 *  (store.tsx → isGroupBuyPreorder). */
function stockViolation(
  products: Array<{
    id: string;
    name: string;
    stock?: number | null;
    variations?: { name: string; price: number; stock?: number }[];
    productType?: "gb" | "onhand";
  }>,
  items: OrderItem[],
  gbScope: GroupBuyPriceScope | null = null,
): string | null {
  for (const it of items) {
    const prod = products.find((x) =>
      it.productId ? x.id === it.productId : x.name === it.name,
    );
    if (!prod) continue;
    if (isGroupBuyPreorder(prod, gbScope)) continue;
    // Per-variant: a tracked variation checks its OWN pool; anything else the
    // base column (effectiveStock resolves the fallback).
    const stock = effectiveStock(prod, it.variation);
    if (it.qty > stock) {
      return stock === 0
        ? `"${prod.name}" is out of stock.`
        : `Only ${stock} of "${prod.name}" left in stock, and you have ${it.qty} in your cart.`;
    }
  }
  return null;
}

/**
 * Reject lines for products the owner took off sale (`purchasable: false`, set
 * in Group Buys → Pricing). The storefront disables the button
 * (product-cta.buildProductCta) and the cart refuses the add (store.tsx), but
 * both are UX: this is the boundary a stale tab, a re-add from a long-lived
 * cart, or a hand-rolled request has to clear.
 *
 * No group-buy pre-order exemption here, unlike stockViolation: "paused" is the
 * owner's explicit decision about the product itself, not a stock state a round
 * is expected to outlive. Lines matching no product are skipped — the same rule
 * stockViolation uses, so every guard judges the same set of lines.
 */
function purchasableViolation(
  products: Array<{ id: string; name: string; purchasable?: boolean }>,
  items: OrderItem[],
): string | null {
  for (const it of items) {
    const prod = products.find((x) =>
      it.productId ? x.id === it.productId : x.name === it.name,
    );
    if (prod?.purchasable === false) {
      return `"${prod.name}" isn't available right now. Please remove it from your cart.`;
    }
  }
  return null;
}

/** The catalog ids the order's lines resolve to — productId first, exact-name
 *  fallback, unmatched lines skipped: the same matching rule stockViolation
 *  uses, so the two-ways mixing re-check judges exactly the lines the other
 *  guards saw. */
/** The order's lines as the group-buy MOQ rule reads them — matched to the
 *  catalog exactly like matchedProductIds, so the gb tag comes from the server's
 *  own product rows, never the client. */
function moqLines(
  products: Array<{ id: string; name: string; productType?: MoqLine["productType"] }>,
  items: OrderItem[],
): MoqLine[] {
  return items.flatMap((it) => {
    const prod = products.find((x) =>
      it.productId ? x.id === it.productId : x.name === it.name,
    );
    return prod ? [{ id: prod.id, productType: prod.productType, qty: it.qty }] : [];
  });
}

function matchedProductIds(
  products: Array<{ id: string; name: string }>,
  items: OrderItem[],
): string[] {
  return items.flatMap((it) => {
    const prod = products.find((x) =>
      it.productId ? x.id === it.productId : x.name === it.name,
    );
    return prod ? [prod.id] : [];
  });
}

/**
 * Re-run the tenant's Smart Checkout rules (lib/storefront/checkout-rules)
 * against the stored catalog and config, so the server enforces exactly what
 * the cart UI showed — a tampered or stale client can't skip them. Returns the
 * first blocking violation as a customer-facing error, or null when the order
 * passes. `clientFee` is the RAW adminFee the checkout echoed (the fee it
 * displayed): when admin-fee validation is on and that snapshot no longer
 * matches the configured fee, the order is rejected so the customer never pays
 * a total they didn't see. Legacy clients that send no snapshot skip the check
 * (the server-stamped fee remains authoritative either way). `chargedFee` is the
 * fee this order is really stamped with: 0 when the tenant isn't entitled, and 0
 * on a group-buy add-on whose buyer already paid it (admin-fee-once.ts).
 */
function checkoutRulesViolation(
  config: Record<string, unknown>,
  catalog: Product[],
  items: OrderItem[],
  clientFee: unknown,
  chargedFee: number,
): string | null {
  const rules = normalizeCheckoutRules(config.checkoutRules);

  if (rules.adminFeeValidation && rules.ruleBasedCheckout && clientFee && typeof clientFee === "object") {
    const shown = Math.max(0, num((clientFee as Record<string, unknown>).amount));
    if (shown !== chargedFee) {
      return "The store's fees changed while you were checking out. Please review your updated total and try again.";
    }
  }

  // Rebuild cart lines from the order's items. Lines match by productId
  // (stamped at checkout) or exact name; unmatched lines aren't rule-checked,
  // same as stockViolation.
  const lines = items.flatMap((it) => {
    const product = catalog.find((p) =>
      it.productId ? p.id === it.productId : p.name === it.name,
    );
    return product ? [{ product, qty: it.qty }] : [];
  });
  const blocked = checkoutRuleViolations(lines, catalog, config.checkoutRules).find(
    (v) => v.blocking,
  );
  return blocked?.message ?? null;
}

/** The order's items subtotal — the base a percentage admin fee is charged on
 *  (same prices the order stores and every total surface sums). */
function itemsSubtotal(items: OrderItem[]): number {
  return items.reduce((s, it) => s + it.price * it.qty, 0);
}

/**
 * Re-derive the SERVER-AUTHORITATIVE shipping fee + courier from the tenant's
 * configured shipping locations, keyed by the `locationId` the checkout sent.
 * Mirrors the admin-fee stamp: the client's displayed fee is never trusted, so a
 * tampered or stale selection can't undercharge shipping. Mutates the order in
 * place. No-ops when the store has no shipping locations configured, or the
 * order carries no locationId (legacy/unconfigured checkout → keep what was
 * sent). An unknown or inactive locationId zeroes the fee and clears the courier
 * — a pick that no longer exists can't smuggle a charge through.
 */
/**
 * Server-authoritative needle size (FEATURES.STORE_NEEDLE_CHOICE): swap the
 * option ID the checkout sent for the owner's label, or drop it. Returns an
 * error when the store requires a choice and none valid was made.
 */
async function stampNeedle(
  config: Record<string, unknown>,
  p: Order,
  tenantId: string,
): Promise<string | null> {
  const entitled = await hasFeature(tenantId, FEATURES.STORE_NEEDLE_CHOICE);
  const res = resolveNeedleForOrder(config.needleChoice, entitled, p.customer.needle);
  if (!res.ok) return res.error;
  const { needle: _sent, ...rest } = p.customer;
  void _sent;
  p.customer = res.needle ? { ...rest, needle: res.needle } : rest;
  return null;
}

function stampShipping(
  config: Record<string, unknown>,
  p: Order,
  catalog: Product[],
  promo: PromoEngineContext,
): void {
  // Two independent waivers, either one is enough: a tagged free-shipping
  // product in the order, or the store-wide minimum-spend rule
  // (lib/storefront/free-shipping) — measured on the RE-PRICED items subtotal,
  // so this must run after repriceOrderItems, exactly as the cart measures it.
  const freeShipping =
    orderHasFreeShippingProduct(p.items, catalog) ||
    qualifiesForFreeShipping(promo.freeShipping, itemsSubtotal(p.items), {
      entitled: promo.freeShippingEntitled,
      campaignWindow: promo.campaignWindow,
    });
  const locationId = p.shipping.locationId;
  const couriers = Array.isArray(config.couriers)
    ? (config.couriers as Array<Record<string, unknown>>)
    : [];
  const locations = Array.isArray(config.shippingLocations)
    ? (config.shippingLocations as Array<Record<string, unknown>>)
    : [];
  // No location sent: either a legacy/unconfigured checkout (keep what the
  // client sent), or a COD/no-location courier (Lalamove, Maxim…) the customer
  // picked. Those carry no shipping fee, so when the sent courier matches an
  // active no-location courier, zero the fee and re-stamp its name — a tampered
  // client can't smuggle a shipping charge onto a COD pick.
  if (!locationId) {
    const cod = couriers.find(
      (c) =>
        (c ?? {}).active !== false &&
        (c ?? {}).noLocation === true &&
        str((c ?? {}).name, 120) === p.courier,
    );
    if (cod) {
      p.shipping.fee = 0;
      p.courier = str(cod.name, 120);
    }
    return;
  }
  if (locations.length === 0) return;
  const loc = locations.find(
    (l) => String((l ?? {}).id ?? "") === locationId && (l ?? {}).active !== false,
  );
  if (!loc) {
    p.shipping.fee = 0;
    p.courier = "";
    return;
  }
  p.shipping.fee = effectiveShippingFee(loc.price, freeShipping);
  // Re-stamp the courier NAME from config so it matches the linked courier;
  // fall back to the client-sent name only when the courier was since removed.
  const courier = couriers.find((c) => String((c ?? {}).id ?? "") === String(loc.courierId ?? ""));
  if (courier) p.courier = str(courier.name, 120);
}

/**
 * Re-derive the SERVER-AUTHORITATIVE QR PH processing fee and stamp it on the
 * order. Mirrors the admin-fee and shipping stamps: whatever the client sent is
 * discarded and the fee is recomputed from the tenant's OWN config — the method
 * the owner tagged as QR PH — so a tampered payload cannot skip the charge.
 *
 * Must run AFTER repriceOrderItems, the admin-fee stamp, stampShipping and
 * stampDiscount, because the percentage is charged on what those produce.
 *
 * Returns a customer-facing error only in the one case we refuse to ship
 * silently: the checkout displayed a SMALLER fee than we would now charge, so
 * placing the order would bill more than the customer agreed to. Charging the
 * same or less always proceeds — a price that moved mid-checkout is not a
 * reason to reject someone's order.
 */
function stampPaymentFee(
  config: Record<string, unknown>,
  p: Order,
  entitled: boolean,
  shown: unknown,
): string | null {
  const base = paymentFeeBase({
    subtotal: itemsSubtotal(p.items),
    discount: p.discount?.amount ?? 0,
    shipping: p.shipping?.fee ?? 0,
    adminFee: p.adminFee?.amount ?? 0,
  });
  const fee = activePaymentFee(config.paymentMethods, p.paymentMethod, base, entitled);
  if (paymentFeeOvercharges(shown, fee?.amount ?? 0)) {
    return "The store's fees changed while you were checking out. Please review your updated total and try again.";
  }
  p.paymentFee = fee ?? undefined;
  return null;
}

/**
 * Re-run the tenant's Group Buy rules (lib/storefront/group-buy-rules) against
 * the order's items, so the server enforces exactly what the cart drawer
 * validated — a tampered or stale client can't skip them. Only fires when the
 * engine is on AND its checkout-validation toggle is on; the caller gates on
 * the FEATURES.GB_RULES entitlement. Returns the first violation as a
 * customer-facing error, or null when the order complies.
 */
function groupBuyViolation(
  config: Record<string, unknown>,
  items: OrderItem[],
  catalog: Product[],
): string | null {
  const rules = normalizeGroupBuyRules(config.groupBuyRules);
  if (!rules.enabled || !rules.validation.checkout) return null;
  const lines = items.map((it) => ({ name: it.name, qty: it.qty }));
  const legacy = groupBuyViolations(rules, lines)[0];
  if (legacy) return legacy;
  // Order Ratio Control — classify each line by the admin's per-product tag
  // (carried on the live catalog row), falling back to the name heuristic. Only
  // a BLOCKING (strict / auto_add residual) violation rejects the order; warn
  // mode never hard-blocks server-side, matching the cart.
  const ratioLines: RatioLine[] = items.map((it) => {
    const p = catalog.find((c) => (it.productId ? c.id === it.productId : c.name === it.name));
    return {
      name: it.name,
      qty: it.qty,
      category: p?.category,
      sequence: p?.sequence,
      productClass: p?.productClass,
    };
  });
  const rv = ratioViolation(rules, ratioLines);
  return rv?.blocking ? rv.message : null;
}

/** Apply an order's line items to a product list (− on deduct, + on restock),
 *  clamping at zero. Delegates to the shared per-variation engine so the demo
 *  path moves a tracked variation's own pool (and the base column otherwise)
 *  exactly like the DB path. Lines match by productId else exact name. */
function adjustProductStock(
  products: Product[],
  items: OrderItem[],
  move: Exclude<InventoryMove, null>,
): Product[] {
  return applyStockMoveToProducts(products, items, move);
}

/**
 * Stamp the order with the group buy it belongs to (or null) — SERVER-SIDE,
 * from the tenant's live group buys at the moment of placement, never from the
 * client. The name is snapshotted alongside the id so supplier reports survive
 * later renames. No-ops (stamps null) when the tenant lacks groupbuy.module.
 */
async function stampGroupBuy(
  p: Order,
  tenantId: string,
  demoSlug: string,
  /** The order's product ids as resolved against the catalog (id OR name, the
   *  same way pricing resolves lines). Omitted → the client's own productIds. */
  resolvedIds?: string[],
): Promise<(GroupBuyPriceScope & { moqVials?: number | null; excludedVariations?: Record<string, string[]> }) | null> {
  p.groupBuyId = null;
  p.groupBuyName = null;
  try {
    const caps = await resolveGroupBuyCaps(tenantId);
    if (!caps.enabled) return null;
    const groupBuys = await loadGroupBuys(tenantId, demoSlug);
    const orderedIds =
      resolvedIds ??
      p.items.map((it) => it.productId).filter((id): id is string => typeof id === "string" && id.length > 0);
    const gb = groupBuyForOrder(groupBuys, caps, orderedIds);
    if (!gb) return null;
    p.groupBuyId = gb.id;
    p.groupBuyName = gb.name;
    // Pricing scope for THIS attributed round: only its assigned products (or the
    // whole catalog when assignment is off / the round covers all) get gbPrice.
    // Returned so repriceOrderItems prices exactly the round's products — never an
    // off-round gb product that merely rode along in the same order.
    const coversAll = !caps.productAssignment || gb.productIds.length === 0;
    // moqVials rides along so placement enforces the per-customer minimum of
    // THIS round (gb-moq-kits) — the same round the cart read it from.
    return {
      coversAll,
      productIds: coversAll ? [] : gb.productIds,
      moqVials: gb.moqVials ?? null,
      // Options the owner unticked for THIS round — refused at the guard below.
      excludedVariations: gb.excludedVariations ?? {},
    };
  } catch {
    /* attribution is best-effort — never block checkout on it */
    return null;
  }
}

/**
 * Pay-after-close group buys (branding.config.groupBuyInvoice, lib/storefront/
 * gb-invoice.ts). For an order the attribution above put in a live round:
 * the shipping fee becomes the owner's flat fee — or 0 when this customer
 * already has an order in the round (an add-on to the same invoice) — and the
 * order is taken unpaid, since payment is settled on the invoice sent at close.
 * Keyed on the store's payment mode (gb-payment-mode.ts), which the website and
 * the app checkout both read. Null when the store pays first or the order isn't
 * in a round.
 */
async function stampGroupBuyInvoice(
  config: Record<string, unknown>,
  p: Order,
  tenantId: string,
): Promise<GroupBuyInvoiceStamp | null> {
  if (gbPaymentModeFor(config) !== "pay_later" || !p.groupBuyId) return null;
  // A website tab opened before the store switched to pay-after-close still
  // shows the payment step: a buyer who already paid keeps that payment (the
  // invoice sender skips an order paid the ordinary way) instead of losing it.
  if (currentAppShopperScope() === null && p.paymentProof) return null;
  const settings = normalizeGroupBuyInvoice(config.groupBuyInvoice);
  const addOn = await hasOrderInRound(tenantId, p.groupBuyId);
  p.shipping.fee = invoiceShippingFee(settings, addOn);
  p.paymentMethod = INVOICE_PAYMENT_METHOD;
  p.paymentStatus = "pending";
  p.paymentProof = null;
  return { addOn, roundName: p.groupBuyName ?? "" };
}

/**
 * Has this shopper already ordered in the round? Matched by their account id,
 * read from the session — never the payload, and never a typed phone number,
 * which anyone could copy to dodge the fee. A cancelled or trashed order
 * doesn't count. No account = not an add-on.
 */
async function hasOrderInRound(tenantId: string, groupBuyId: string): Promise<boolean> {
  const account = await getSignedInCustomer(tenantId).catch(() => null);
  if (!account) return false;
  const prior = await withTenant(tenantId, (db) =>
    db.storefrontOrder.findFirst({
      where: { ...ACTIVE_ORDERS_WHERE, groupBuyId, status: { not: "cancelled" }, customerAccountId: account.id },
      select: { id: true },
    }),
  );
  return prior !== null;
}

/**
 * Did this buyer already pay the admin fee in the order's round? Only when the
 * store charges it once per group buy (branding.config.adminFee.oncePerGroupBuy)
 * and the order was attributed to a round. The buyer is the signed-in account
 * (read from the session), else the email / phone on the order
 * (admin-fee-once.ts says why that is the best a store without accounts has).
 */
async function adminFeeAlreadyPaid(
  tenantId: string,
  config: Record<string, unknown>,
  p: Order,
): Promise<boolean> {
  if (!normalizeAdminFee(config.adminFee).oncePerGroupBuy || !p.groupBuyId) return false;
  const groupBuyId = p.groupBuyId;
  const account = await getSignedInCustomer(tenantId).catch(() => null);
  const prior = await withTenant(tenantId, (db) =>
    db.storefrontOrder.findMany({
      where: { ...ACTIVE_ORDERS_WHERE, groupBuyId, status: { not: "cancelled" } },
      select: { status: true, customer: true, customerAccountId: true, adminFee: true },
    }),
  );
  return hasPaidAdminFeeInRound(prior, {
    accountId: account?.id ?? null,
    email: p.customer.email,
    phone: p.customer.phone,
  });
}

/**
 * Stamp whether this is a RESELLER order — server-side, from the httpOnly
 * `sf.reseller` cookie, never from the client. Returns the decision so the MOQ
 * validation below can key off it.
 *
 * The cookie is checked against the tenant AND the current password version, so
 * a session minted for another store, or under a password the owner has since
 * changed, does not qualify. Best-effort like the group-buy stamp: a failure
 * here means the order records as retail, which is the safe direction (retail is
 * the higher price, and the wholesale tier is applied by the re-price on its own
 * MOQ evidence rather than on this flag).
 */
function resellerOrderType(
  caps: ResellerCapabilities,
  unlocked: boolean,
): "retail" | "reseller" {
  return caps.resellerPage && unlocked ? "reseller" : "retail";
}


/**
 * Block on-hand (non-group-buy) products at checkout when a run is live and the
 * owner has turned on-hand sales off (branding.config.groupBuyAllowOnHand ===
 * false). Mirrors the storefront cart gate (store.tsx → isOnHandBlocked) so a
 * stale or tampered client can't sneak a paused product through. Returns the
 * first offending product's message, or null when the order is allowed.
 */
async function groupBuyOnHandViolation(
  config: Record<string, unknown>,
  tenantId: string,
  demoSlug: string,
  items: OrderItem[],
  catalog: Product[],
): Promise<string | null> {
  return evaluateOnHandGate(config, tenantId, demoSlug, withProductTypes(items, catalog), {
    resolveCaps: resolveGroupBuyCaps,
    loadGroupBuys,
  });
}

/**
 * Attach each line's intrinsic order-path tag (Product.productType) from the
 * live catalog, for the per-way gate (storefront/on-hand-gate.decideWayBlock).
 *
 * An OrderItem doesn't carry the tag — the client never sends it, and it
 * wouldn't be trustworthy if it did — so it is resolved SERVER-SIDE here, by the
 * same match rule the re-price uses (checkout.authoritativeItemPrice): by
 * productId when present, else by name. A line matching no catalog product stays
 * untagged, the same skip rule the stock and re-price checks apply.
 *
 * Without this the gate saw every line as untagged, so between rounds a
 * group-buy pre-order read as ships-now stock and sailed past a closed
 * group-buy way.
 */
function withProductTypes(items: OrderItem[], catalog: Product[]): OnHandGateItem[] {
  return items.map((it) => {
    const live = catalog.find((p) => (it.productId ? p.id === it.productId : p.name === it.name));
    return { productId: it.productId, name: it.name, productType: live?.productType };
  });
}

/**
 * Re-derive the SERVER-AUTHORITATIVE discount from the tenant's configured promo
 * codes, keyed by the `code` the checkout applied. Mirrors stampShipping/the
 * admin-fee stamp: the client's displayed amount is never trusted, so a tampered
 * client can't inflate the discount. Mutates the order in place. No-ops (clears
 * the discount) when no code was applied. Returns a customer-facing error string
 * when a code WAS applied but is no longer valid (deactivated / expired / over
 * its usage limit / cart fell below the minimum) so the customer is never charged
 * a total that silently differs from the one they saw — null when it's fine.
 */
function stampDiscount(
  config: Record<string, unknown>,
  p: Order,
  campaignWindow: CampaignWindow | null,
): string | null {
  const applied = p.discount?.code;
  if (!applied) {
    p.discount = undefined;
    return null;
  }
  const codes = normalizePromoCodes(config.promoCodes);
  const promo = findPromoCode(codes, applied);
  const subtotal = itemsSubtotal(p.items);
  // The campaign window gates campaign-only codes against the SERVER clock — a
  // tab left open past the end of the sale can't place an order with one.
  const err = promoCodeError(promo, subtotal, "", new Date(), campaignWindow);
  if (err || !promo) {
    return "The discount code is no longer valid. Please review your total and try again.";
  }
  p.discount = { code: promo.code, label: promoLabel(promo.code), amount: promoDiscountAmount(promo, subtotal) };
  return null;
}

/**
 * Resolve an applied code that is NOT one of the store's promo codes as a
 * customer reward (referral code, reward voucher, STORE-CREDIT). `hold: null`
 * means "not a reward code", and the ordinary promo stamp then decides.
 */
async function stampRewardCode(
  tenantId: string,
  config: Record<string, unknown>,
  p: Order,
  market: Market | null,
): Promise<{ hold: RewardHold | null } | { error: string }> {
  const code = p.discount?.code;
  if (!code || findPromoCode(normalizePromoCodes(config.promoCodes), code)) return { hold: null };
  const account = await getSignedInCustomer(tenantId).catch(() => null);
  const reward = await resolveRewardCode(tenantId, {
    code,
    subtotal: itemsSubtotal(p.items),
    international: market === "international",
    mode: "place",
    buyer: {
      accountId: account?.id ?? null,
      email: p.customer?.email ?? "",
      phone: p.customer?.phone ?? "",
      name: p.customer?.name ?? "",
      address: [p.shipping?.address, p.shipping?.barangay, p.shipping?.city].filter(Boolean).join(" "),
    },
  });
  if (!reward) return { hold: null };
  if (!reward.ok) return { error: reward.error };
  p.discount = reward.discount;
  return { hold: reward.hold };
}

/**
 * Best-effort: bump a promo code's `used` counter by one after an order that
 * applied it is genuinely stored (so usage limits actually tighten). Locked
 * read-modify-write on branding.config.promoCodes. NEVER
 * throws — a failed counter update must not fail an already-placed order, and the
 * worst case is a code that under-counts its uses.
 */
async function incrementPromoUsage(tenantId: string, slug: string, code: string | undefined): Promise<void> {
  if (!code) return;
  const bump = (config: Record<string, unknown>): { next: Record<string, unknown>; changed: boolean } => {
    const codes = normalizePromoCodes(config.promoCodes);
    let changed = false;
    const promoCodes = codes.map((c) => {
      if (c.code.toUpperCase() === code.toUpperCase()) {
        changed = true;
        return { ...c, used: c.used + 1 };
      }
      return c;
    });
    return { next: { ...config, promoCodes }, changed };
  };
  try {
    // Under the branding row lock (updateBrandingConfig): two orders using the
    // same code at once each add their +1, and neither can erase an owner's
    // settings save that lands in between.
    const written = await updateBrandingConfig(
      tenantId,
      (config) => {
        const { next, changed } = bump(config);
        return changed ? next : null;
      },
      { demoKey: slug },
    );
    if (written && !isDemoMode()) revalidateTenant(tenantId, slug);
  } catch {
    /* best-effort — never block a placed order on the usage counter */
  }
}

/** Shape the normalized Order into the columns/JSON the DB row expects.
 *  Note: `orderNumber` is intentionally NOT set here — it is generated
 *  server-side per tenant in createStorefrontOrder() and never trusted from the
 *  client. */
function orderToDbCreate(tenantId: string, p: Order) {
  return {
    tenantId,
    status: p.status,
    paymentStatus: p.paymentStatus,
    paymentMethod: p.paymentMethod,
    paymentProofUrl: p.paymentProof,
    customer: p.customer as unknown as Prisma.InputJsonValue,
    shipping: p.shipping as unknown as Prisma.InputJsonValue,
    items: p.items as unknown as Prisma.InputJsonValue,
    statusHistory: (p.statusHistory ?? []) as unknown as Prisma.InputJsonValue,
    // NULL (column default) when no fee was charged — omit rather than store {}.
    ...(p.adminFee ? { adminFee: p.adminFee as unknown as Prisma.InputJsonValue } : {}),
    // Same rule for the QR PH processing fee: NULL when none was charged.
    ...(p.paymentFee ? { paymentFee: p.paymentFee as unknown as Prisma.InputJsonValue } : {}),
    // NULL when no code was applied — omit rather than store {}.
    ...(p.discount ? { discount: p.discount as unknown as Prisma.InputJsonValue } : {}),
    // NULL when the order carries no raffle tickets.
    ...(p.raffle ? { raffle: p.raffle as unknown as Prisma.InputJsonValue } : {}),
    groupBuyId: p.groupBuyId ?? null,
    groupBuyName: p.groupBuyName ?? null,
    // Server-stamped (resellerOrderType); "retail" for every ordinary order.
    orderType: p.orderType === "reseller" ? "reseller" : "retail",
    courier: p.courier,
    trackingNumber: p.trackingNumber,
    shippingNote: p.shippingNote,
    // Written once, at placement. There is deliberately no path that updates it
    // afterwards — cleanPatch does not accept it (see updateStorefrontOrderAction).
    customerNote: p.customerNote ?? "",
    // Only dual-currency (market) orders carry one; every other order leaves the
    // column at its "" default, so this write path is unchanged for them.
    ...(p.currency ? { currency: p.currency } : {}),
    placedAt: new Date(p.date),
  };
}

// ── Proof of payment upload (ImageKit) — PUBLIC (anonymous checkout) ──────────

/**
 * Upload a customer's proof-of-payment screenshot to the tenant's own ImageKit
 * folder and return its hosted URL. The folder is forced from the server-derived
 * tenantId, so a buyer on store A can't write into store B's namespace. In demo
 * mode (and as a graceful fallback when ImageKit isn't configured) the bytes
 * round-trip as a data URL so checkout never hard-fails on a missing key.
 */
export async function uploadPaymentProofAction(formData: FormData): Promise<UploadProofResult> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { error: "Store not found." };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "No file provided." };
  if (file.size > MAX_PROOF_BYTES) return { error: "Image too large (max 10 MB)." };

  // `file.type` is a browser hint, not a fact — several Android pickers and
  // in-app webviews report "" or application/octet-stream for a real JPEG.
  // classifyProofFile falls back to the extension so those receipts get
  // through, and refuses the rest with copy the customer can act on.
  const verdict = classifyProofFile(file.name || "", file.type || "");
  if (!verdict.ok) {
    // A refusal here is invisible to the operator otherwise: the bytes never
    // reach ImageKit, so nothing shows up in the media library or the logs and
    // "the store won't let me upload" arrives with no way to diagnose it.
    console.warn(
      `[payment-proof] refused for tenant ${tenantId}: ` +
        `name=${file.name || "(none)"} type=${file.type || "(none)"} size=${file.size}`,
    );
    return { error: verdict.reason };
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  // Demo, or ImageKit not configured → inline the image so checkout still works.
  if (isDemoMode() || !imageKitConfigured()) {
    return { url: `data:${file.type};base64,${bytes.toString("base64")}` };
  }

  let uploaded;
  try {
    uploaded = await uploadTenantMedia({
      tenantId,
      file: bytes,
      fileName: `payment-proof-${file.name || "image"}`,
      tags: ["payment-proof"],
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Upload failed." };
  }

  // Record the asset for the tenant's media library (best-effort — the image is
  // already hosted, so a failed audit row must not throw away the upload).
  try {
    await withTenant(tenantId, (db) =>
      db.mediaAsset.create({
        data: { tenantId, imagekitId: uploaded.fileId, url: uploaded.url, type: "payment-proof" },
      }),
    );
  } catch {
    /* non-fatal — media-library audit row only */
  }

  return { url: uploaded.url };
}

// ── Place order — PUBLIC (anonymous checkout) ─────────────────────────────────

/**
 * Persist an order placed at checkout. PUBLIC: the tenant is resolved from the
 * request host (never the client). The order number is generated SERVER-SIDE,
 * per tenant, and returned so the UI/chat/tracking all reference the exact value
 * that was stored. Any client-supplied orderNumber is ignored.
 */
/**
 * The display symbol the demo fixture rows should carry.
 *
 * The demo paths used to hand `dbProductToStorefront` a literal "₱", which
 * pinned a demo tenant to pesos however its branding was configured — the live
 * path beside them already reads the setting. Empty string is a valid answer:
 * dbProductToStorefront falls back on its own when the store has set nothing.
 */
function demoDisplaySymbol(slug: string): string {
  const config = (getDemoBranding(slug).config ?? {}) as Record<string, unknown>;
  return String(config.currency ?? "");
}

/**
 * The live (DB) placement path's every read, re-derive and blocking rule, in
 * order: trial pause → store closed → catalog → group-buy attribution →
 * reseller/MOQ → re-price → admin fee → shipping → discount → QR PH fee →
 * purchasable → stock → two-ways mix → Smart Checkout → Group Buy rules →
 * on-hand gate. Stamps `p` in place and returns the first customer-facing
 * error, or the config + slug placement goes on to use.
 *
 * Shared by placeStorefrontOrderAction and quoteStorefrontOrderAction so the
 * app's quoted total is, by construction, what placement would charge. NOT
 * exported: every export of a "use server" module is a public endpoint.
 */
type LiveOrderCheck =
  | {
      ok: true;
      config: Record<string, unknown>;
      slug: string;
      invoice: GroupBuyInvoiceStamp | null;
      /** The attributed round's scope — the Bunuan cap re-checks it inside the insert. */
      gbScope: BunuanScope;
      /** A referral / voucher / store-credit code to claim inside the insert. */
      rewardHold: RewardHold | null;
    }
  | { error: string };

/**
 * Raffle promo (lib/storefront/raffle): stamp the order's tickets and append
 * the server-priced slot line. `p.items` must already be the RE-PRICED product
 * lines (slot lines split off) so the earned tickets measure product spend
 * only. Runs after the discount stamp (slots are never discounted and never
 * count toward a code's minimum) and before the QR PH fee (charged on slots
 * too). International orders take no part: the raffle is priced in pesos.
 */
async function stampRaffle(
  tenantId: string,
  config: Record<string, unknown>,
  p: Order,
  slotsAsked: number,
  market: Market | null,
): Promise<string | null> {
  const entitled = market !== "international" && (await hasFeature(tenantId, FEATURES.STORE_RAFFLE));
  const promo = normalizeRafflePromo(config.raffle);
  // Only a capped raffle pays for the count. Two orders racing for the very
  // last slots can both pass; the owner sees it in Raffle → Entries.
  const taken = entitled && promo.totalSlots > 0 ? await countRaffleEntriesTaken(tenantId, promo.id) : 0;
  const res = raffleForOrder(promo, entitled, itemsSubtotal(p.items), slotsAsked, Date.now(), taken);
  if ("error" in res) return res.error;
  if (res.slotLine) p.items = [...p.items, res.slotLine];
  p.raffle = res.stamp ?? undefined;
  return null;
}

/**
 * A raffle-slot-only order: no products, so nothing to ship, price, stock or
 * group-buy. Only a store selling slots on their own ("standalone") takes it.
 * Every product-side fee and code is cleared; the QR PH fee still applies.
 */
async function validateSlotOnlyOrder(
  tenantId: string,
  config: Record<string, unknown>,
  p: Order,
  slots: number,
  market: Market | null,
  clientPaymentFee: unknown,
): Promise<LiveOrderCheck> {
  const raffleError = await stampRaffle(tenantId, config, p, slots, market);
  if (raffleError) return { error: raffleError };
  if (!p.raffle) return { error: "Your cart is empty." };
  const { locationId: _location, ...shipping } = p.shipping;
  void _location;
  p.shipping = { ...shipping, fee: 0 };
  p.courier = "";
  p.adminFee = undefined;
  p.discount = undefined;
  p.groupBuyId = null;
  p.groupBuyName = null;
  p.orderType = "retail";
  const paymentFeeError = stampPaymentFee(
    config,
    p,
    await hasFeature(tenantId, FEATURES.STORE_QRPH_FEE),
    clientPaymentFee,
  );
  if (paymentFeeError) return { error: paymentFeeError };
  const slug = (await getTenantSlug()) ?? tenantId;
  return { ok: true, config, slug, invoice: null, gbScope: null, rewardHold: null };
}

async function validateLiveOrder(
  tenantId: string,
  p: Order,
  clientFee: unknown,
  clientPaymentFee: unknown,
): Promise<LiveOrderCheck> {
  // Trial expiry (trial system): a paused store takes no orders — the same
  // server-side rule that swaps the public storefront for the pause card, so
  // a stale/forged client can't check out around it.
  if (isTrialPaused(await getTrialState(tenantId))) {
    return { error: "This store is currently on pause and isn't accepting orders right now." };
  }

  // Same server-authoritative fee stamp as the demo path — read through the
  // tag-invalidated tenant cache, so checkout charges exactly what the
  // storefront (which renders from the same cache) displayed.
  const { branding } = await getTenantContext(tenantId);
  const storedConfig = (branding?.config ?? {}) as Record<string, unknown>;
  // Dual-currency stores: the order is checked out on ITS market's view of the
  // config (currency, shipping rates, payment methods, fees, promos — see
  // lib/storefront/intl-market) and priced from that market's catalog below.
  // Only a store that really sells in two markets may name one; anything else
  // asking for International is refused rather than quietly charged in pesos.
  const market: Market | null =
    isMarket(p.market) && isDualMarket(storedConfig) ? p.market : null;
  if (p.market === "international" && market !== "international") {
    return { error: "International orders aren't open on this store." };
  }
  const config = market ? applyMarketConfig(storedConfig, market) : storedConfig;

  // The owner closed the shop (store admin → Store Status). Checked here,
  // before the catalog load and any write, for the same reason the trial-pause
  // guard above it is: the client's refusal is UX, this is the rule. Read from
  // the same tag-invalidated cache the storefront rendered from, so the two
  // cannot disagree about whether the shop was open.
  if (isStoreClosed(config.storeStatus)) {
    return { error: STORE_CLOSED_BLOCK_MESSAGE };
  }

  // Raffle slots are virtual lines with no catalog product: split them off
  // before any product rule sees the cart, and re-add the server-priced line
  // after the discount (stampRaffle). A slots-only cart takes its own path.
  const raffleAsk = splitRaffleLines(p.items);
  p.items = raffleAsk.products;
  if (p.items.length === 0) {
    return validateSlotOnlyOrder(tenantId, config, p, raffleAsk.slots, market, clientPaymentFee);
  }

  // Load the live catalog FIRST (full rows — the stock guard, Smart Checkout
  // rules and re-pricing below all key off it). Reading through the same
  // tag-invalidated tenant cache the storefront renders from.
  const rows = await withTenant(tenantId, (db) =>
    db.product.findMany({ where: { status: { not: "archived" } } }),
  );
  const catalogRaw = rows.map((r) =>
    dbProductToStorefront(r as unknown as DbProductRowMap, String(config.currency ?? "")),
  );
  // The SAME wholesale decision the storefront render and the price refresh
  // make (resolveWholesaleAccess), from the same inputs. Reading the bare
  // `wholesalePricing` cap here instead is what charged an unlocked reseller
  // on a page-only tenant ₱10/unit for a cart the page quoted at ₱7: the page
  // honoured their verified session and placement did not.
  const resellerCaps = await resolveResellerCaps(tenantId);
  const resellerUnlocked = await isResellerUnlocked(
    tenantId,
    readResellerCredential(config).version,
  );
  const wholesaleAccess = resolveWholesaleAccess(resellerCaps, resellerUnlocked);
  const catalogResold = stripResellerPricing(
    catalogRaw,
    wholesaleAccess.visible,
    wholesaleAccess.visible,
  );
  // Made-to-order, same fail-closed shape and for the same reason: the flag
  // lives in product metadata and outlives a revoked grant, so an unentitled
  // tenant's placement catalog must not carry it. This is the boundary a stale
  // tab or a hand-rolled request has to clear — the storefront's strip is UX.
  const catalogMade = stripMadeToOrder(
    catalogResold,
    await hasFeature(tenantId, FEATURES.STORE_MADE_TO_ORDER),
  );
  // Promo engine: the Sale Campaign window (campaign-only sale prices + codes)
  // and the free-shipping rule, from the SAME resolver the price refresh uses
  // and the same decisions the storefront render makes. Campaign-only sale
  // prices are stamped here and checked against the server clock by the sale
  // rule, so an order placed after the sale ends pays the list price.
  const promo = await resolvePromoEngine(tenantId, config);
  const catalogAll = stampCampaignWindow(catalogMade, promo.campaignWindow);
  // A market order is priced from that market's catalog — for International,
  // the USD view of each product. Every line must be IN it — checked here, ahead
  // of the general re-price refusal, so a peso product in a USD cart gets the
  // market-specific message.
  const catalog = market ? marketCatalog(catalogAll, market) : catalogAll;
  if (market) {
    const stray = p.items.find(
      (it) => !catalog.some((x) => (it.productId ? x.id === it.productId : x.name === it.name)),
    );
    if (stray) return { error: `"${stray.name}" isn't sold in this shop. Please remove it from your cart.` };
    p.currency = marketCurrencyCode(market, currencySymbolToIso(String(storedConfig.currency ?? "")));
  }
  // Tenant slug (used for group-buy attribution + the on-hand gate below).
  const slug = (await getTenantSlug()) ?? tenantId;
  // Group-buy attribution FIRST — it decides whether this order is in a live
  // round AND returns that round's pricing scope, which drives whether GB
  // products re-price at their gbPrice below.
  // Resolved against the catalog the way pricing resolves lines (id, else exact
  // name) — so a line sent without a productId can't slip past attribution or
  // the access gate while still being priced and stocked as a round product.
  const resolvedIds = matchedProductIds(catalog, p.items);
  // Group buys are local only: an International order never joins a round.
  const gbScope =
    market === "international"
      ? ((p.groupBuyId = null), (p.groupBuyName = null), null)
      : await stampGroupBuy(p, tenantId, slug, resolvedIds);
  // Gated group-buy access (Paid Access): an order in a gated round needs the buyer's
  // ACTIVE membership (lib/storefront/gb-access.server). Its own fail-closed
  // read, not the best-effort stamp above — a hand-rolled request or a stale tab
  // can't buy into a round the storefront never showed it.
  const paidError = await paidRoundCheckoutGate(tenantId, slug, resolvedIds);
  if (paidError) return { error: paidError };
  // Server-authoritative item prices: re-read each line from the live catalog
  // so a price the owner changed (or a tampered client) can't be stored. When
  // the order belongs to a live round, that round's group-buy products charge
  // their gbPrice (the single price the group-buy page advertised). Runs before
  // the fee/discount stamps below so they charge the current subtotal.
  // Same combined-quantity scope as the demo path above (and as the cart).
  const wholesaleScope = orderWholesaleScope(p.items, catalog, wholesaleAccess.visible);
  // Reseller attribution, then the gated page's MOQ rule — before the re-price
  // so a rejected order never reaches the stock guard or the promo counter.
  // `moqEnforced` is narrower than "is a reseller": the minimum belongs to the
  // gated price list, so a reseller shopping the ORDINARY storefront of a
  // public-wholesale tenant buys one unit at retail like anybody else.
  p.orderType = resellerOrderType(resellerCaps, resellerUnlocked);
  if (wholesaleAccess.moqEnforced) {
    const violation = resellerMoqViolation(p.items, catalog);
    if (violation) return { error: violation };
  }
  // Every line must match a live product/option — an unmatched one is refused,
  // never kept at the price the browser sent (lib/orders/reprice).
  const repriced = repriceOrderItems(p.items, catalog, gbScope, wholesaleScope);
  if (!repriced.ok) return { error: repriced.error };
  p.items = repriced.items;

  // Admin fee is operator-revocable per tenant (admin → Features) AND
  // Business-exclusive under the trial system: when the tenant isn't entitled
  // or the trial lock is engaged it's neither stamped nor validated, matching
  // the storefront which drops the line. (For non-trial tenants the lock is
  // exactly !hasFeature, so this preserves the old behavior.)
  const adminFeeEntitled = !(await isBusinessExclusiveLocked(
    tenantId,
    FEATURES.STORE_ADMIN_FEE,
  ));
  p.adminFee = adminFeeEntitled
    ? (activeAdminFee(config.adminFee, itemsSubtotal(p.items)) ?? undefined)
    : undefined;
  // "Once per group buy": a buyer's add-on order in a round they already paid
  // the fee in carries none. Needs the round, so it runs after attribution.
  if (p.adminFee && (await adminFeeAlreadyPaid(tenantId, config, p))) p.adminFee = undefined;
  // Shipping fee + courier — re-derived from the tenant's shipping locations,
  // never trusted from the client (same authority as the admin fee).
  stampShipping(config, p, catalog, promo);
  // Needle size — the client sent an option ID; the tenant's config decides the
  // stored label, and a required choice that's missing rejects the order.
  const needleError = await stampNeedle(config, p, tenantId);
  if (needleError) return { error: needleError };
  // Pay-after-close group buys override that fee: one flat fee per customer
  // per round, none on an add-on, and no payment taken now (the invoice comes
  // when the round closes). Before the QR PH stamp, which keys off the method.
  const invoice = await stampGroupBuyInvoice(config, p, tenantId);
  // Discount — re-derived from the tenant's promo codes by the applied code,
  // never trusted from the client. Rejected (not silently dropped) when the
  // code is no longer valid, so the customer never pays a higher total than
  // the one they saw.
  // A code that is not one of the store's promo codes may be a customer
  // referral code, a reward voucher or STORE-CREDIT (lib/storefront/referrals).
  // Resolved here with the same rules the checkout's Apply button used, and
  // claimed inside the order insert so it can't be spent twice.
  const rewardStamp = await stampRewardCode(tenantId, config, p, market);
  if ("error" in rewardStamp) return rewardStamp;
  const rewardHold = rewardStamp.hold;
  if (!rewardHold) {
    const discountError = stampDiscount(config, p, promo.campaignWindow);
    if (discountError) return { error: discountError };
  }
  // Inventory guard: reject the order outright when any line asks for more
  // than the product has in stock, so the admin never has to confirm an
  // order the inventory can't cover. Live-round group-buy lines are
  // pre-orders and exempt (gbScope).
  const paused =
    purchasableViolation(catalog, p.items) ??
    unavailableLineViolation(applyRoundExclusions(catalog, gbScope?.excludedVariations), p.items);
  if (paused) return { error: paused };
  const violation = stockViolation(catalog, p.items, gbScope);
  if (violation) return { error: violation };

  // Two-ways split: one order never mixes group-buy (pre-order) and on-hand
  // lines — the cart blocks it, and this re-check (against the SAME scope the
  // re-price used) stops a stale/tampered client from sneaking a mix through.
  const mixViolation = twoWaysOrderViolation(
    matchedProductIds(catalog, p.items),
    gbScope,
    isOnHandHidden(storedTwoWaysMode(config)),
  );
  if (mixViolation) return { error: mixViolation };

  // Group-buy MOQ: the round's per-customer minimum in vials, re-checked here so
  // a stale/tampered cart can't place a smaller order (gb-moq-kits).
  const moqViolation = groupBuyMoqViolation(moqLines(catalog, p.items), gbScope, gbScope?.moqVials);
  if (moqViolation) return { error: moqViolation };

  // Smart Checkout rules — reject the order when it violates a blocking rule.
  // Entitlement-gated, same as the demo path above.
  const ruleError = (await hasFeature(tenantId, FEATURES.STORE_SMART_CHECKOUT))
    ? checkoutRulesViolation(config, catalog, p.items, clientFee, p.adminFee?.amount ?? 0)
    : null;
  if (ruleError) return { error: ruleError };

  // Group Buy Rules (incl. Order Ratio Control) — entitlement-gated on
  // GB_RULES, re-applied server-side so a stale/tampered client can't bypass a
  // blocking (strict / auto_add) ratio floor. Warn mode never rejects here.
  const gbRuleError = (await hasFeature(tenantId, FEATURES.GB_RULES))
    ? groupBuyViolation(config, p.items, catalog)
    : null;
  if (gbRuleError) return { error: gbRuleError };

  // Group-buy on-hand gate — reject paused on-hand products, matching the cart.
  // (`slug` + group-buy attribution already ran above, before re-pricing.)
  const gbOnHand = await groupBuyOnHandViolation(config, tenantId, slug, p.items, catalog);
  if (gbOnHand) return { error: gbOnHand };

  // Bunuan time: only the vials the round's unfinished kits still need. A fast
  // no-lock check here (so the quote says it too); the binding one runs inside
  // the insert with the round row locked (createStorefrontOrder).
  const bunuanError = await bunuanPrecheck(tenantId, p, gbScope);
  if (bunuanError) return { error: bunuanError };

  // Raffle tickets + bought slots, LAST: every product rule above has run on
  // product lines only, and the slot line joins before the QR PH fee (charged
  // on slots too). After the discount: see stampRaffle.
  const raffleError = await stampRaffle(tenantId, config, p, raffleAsk.slots, market);
  if (raffleError) return { error: raffleError };
  // QR PH processing fee — re-derived from the tenant's tagged payment method,
  // after the fees/discount above because it is charged on their sum. Same
  // entitlement gate the storefront used to decide whether to SHOW the line,
  // re-checked here so a stale or hand-rolled request can't skip the charge.
  const paymentFeeError = stampPaymentFee(
    config,
    p,
    await hasFeature(tenantId, FEATURES.STORE_QRPH_FEE),
    clientPaymentFee,
  );
  if (paymentFeeError) return { error: paymentFeeError };

  return { ok: true, config, slug, invoice, gbScope, rewardHold };
}

export async function placeStorefrontOrderAction(input: unknown): Promise<PlaceOrderResult> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { error: "Store not found." };
  if (await isStorefrontActionBlocked(tenantId)) return { error: STOREFRONT_BLOCKED_MESSAGE };

  const p = normalizeOrderInput(input);
  if (!p.items.length) return { error: "Your cart is empty." };
  // `reachedVia` is the ADMIN's record of the buyer's chat — never the buyer's
  // to declare, so it is dropped from every checkout payload.
  p.customer = withBuyerChannel(p.customer, null);

  // The fee the checkout DISPLAYED, exactly as sent — kept raw (not the
  // normalized p.adminFee, which collapses an explicit zero to undefined) so
  // the admin-fee validation rule can tell "showed no fee" from "legacy client
  // that sent nothing".
  const clientFee = ((input ?? {}) as Record<string, unknown>).adminFee;
  // Same, for the QR PH processing fee: kept RAW so "displayed no fee" is
  // distinguishable from "legacy client that sent nothing at all".
  const clientPaymentFee = ((input ?? {}) as Record<string, unknown>).paymentFee;

  // Seed the fulfillment journey with the opening event so the Track page can
  // show "Order received" with a real timestamp from the moment of checkout.
  if (!p.statusHistory || p.statusHistory.length === 0) {
    p.statusHistory = [{ status: p.status, at: p.date }];
  }

  if (isDemoMode()) {
    // The demo order path has no market-aware pricing; refuse rather than
    // charge a USD cart in pesos.
    if (p.market) return { error: "Two-currency checkout isn't available in demo mode." };
    const slug = (await getTenantSlug()) ?? tenantId;
    const id = p.id || `o-${Date.now()}`;
    // Idempotent retry: the same draft id was already stored → return it, don't
    // mint a second number / duplicate the order.
    const existing = getDemoStoreOrders(slug).find((o) => o.id === id);
    if (existing) return { ok: true, order: existing };
    // Inventory guard: never store an order the stock can't cover. (After the
    // idempotent-retry check, so a committed order is still acknowledged.)
    const demoProductsRaw =
      getDemoStoreProducts(slug) ??
      getDemoProducts(slug).map((dp) =>
        dbProductToStorefront(dp as unknown as DbProductRowMap, demoDisplaySymbol(slug)),
      );
    // Reseller wholesale pricing is entitlement-gated: strip the legs before
    // ANY pricing/rules surface reads the catalog, so an unentitled tenant's
    // re-price can never charge a wholesale tier a tampered client kept
    // (test:reseller-gate) — the same strip page.tsx applies at render.
    const demoResellerCaps = await resolveResellerCaps(tenantId);
    const demoResellerUnlocked = await isResellerUnlocked(
      tenantId,
      readResellerCredential(getDemoBranding(slug).config ?? {}).version,
    );
    const demoWholesaleAccess = resolveWholesaleAccess(
      demoResellerCaps,
      demoResellerUnlocked,
    );
    const demoPromo = await resolvePromoEngine(
      tenantId,
      (getDemoBranding(slug).config ?? {}) as Record<string, unknown>,
    );
    const demoProducts = stampCampaignWindow(
      stripResellerPricing(demoProductsRaw, demoWholesaleAccess.visible, demoWholesaleAccess.visible),
      demoPromo.campaignWindow,
    );
    // Group-buy attribution FIRST — it decides whether this order is in a live
    // round AND returns that round's pricing scope, which drives whether GB
    // products re-price at their gbPrice below.
    const demoGbScope = await stampGroupBuy(p, tenantId, slug);
    // Server-authoritative item prices: re-read each line from the live catalog
    // so a price the owner changed (or a tampered client) can't be stored. When
    // the order belongs to a live round, that round's group-buy products charge
    // their gbPrice (the single price the group-buy page advertised). Runs before
    // the fee/discount stamps below so they charge the current subtotal.
    // Wholesale MOQ is measured across the WHOLE order, per parent product —
    // four colours of 250 Vial Caps are 1,000 units of one product. Built here,
    // before the loop, because a per-line view can never see the combined
    // quantity; built the same way the cart built it, so the two agree.
    const demoWholesaleScope = orderWholesaleScope(
      p.items,
      demoProducts,
      demoWholesaleAccess.visible,
    );
    // Reseller attribution + the gated page's MOQ rule, before the re-price so a
    // rejected order never gets as far as touching stock or the promo counter.
    p.orderType = resellerOrderType(demoResellerCaps, demoResellerUnlocked);
    if (demoWholesaleAccess.moqEnforced) {
      const violation = resellerMoqViolation(p.items, demoProducts);
      if (violation) return { error: violation };
    }
    const demoRepriced = repriceOrderItems(p.items, demoProducts, demoGbScope, demoWholesaleScope);
    if (!demoRepriced.ok) return { error: demoRepriced.error };
    p.items = demoRepriced.items;
    const demoPaused =
      purchasableViolation(demoProducts, p.items) ?? unavailableLineViolation(demoProducts, p.items);
    if (demoPaused) return { error: demoPaused };
    const demoViolation = stockViolation(demoProducts, p.items, demoGbScope);
    if (demoViolation) return { error: demoViolation };
    // Two-ways split: one order never mixes group-buy (pre-order) and on-hand
    // lines — the cart blocks it, and this re-check (against the SAME scope the
    // re-price used) stops a stale/tampered client from sneaking a mix through.
    const demoMix = twoWaysOrderViolation(
      matchedProductIds(demoProducts, p.items),
      demoGbScope,
    );
    if (demoMix) return { error: demoMix };
    const demoMoq = groupBuyMoqViolation(
      moqLines(demoProducts, p.items),
      demoGbScope,
      demoGbScope?.moqVials,
    );
    if (demoMoq) return { error: demoMoq };
    // The admin fee is SERVER-AUTHORITATIVE: re-derived from the tenant's
    // branding config at placement (any client-supplied value is discarded) and
    // snapshotted on the order so a later config change never rewrites it.
    const config = (getDemoBranding(slug).config ?? {}) as Record<string, unknown>;
    // The owner closed the shop (store admin → Store Status). Same rule the
    // storefront renders and the cart enforces, re-checked here because this is
    // the boundary: a stale tab, a replayed request or a hand-rolled POST must
    // not be able to order into a closed store. Demo and DB paths BOTH guard —
    // this branch returns before the DB one is ever reached.
    if (isStoreClosed(config.storeStatus)) {
      return { error: STORE_CLOSED_BLOCK_MESSAGE };
    }
    // Smart Checkout rules — reject the order when it violates a blocking rule.
    // Entitlement-gated: a tenant without the feature keeps any saved rules
    // dormant, matching the storefront (which strips brand.checkoutRules).
    // Admin fee is operator-revocable per tenant (admin → Features). When the
    // tenant isn't entitled the fee is neither stamped nor validated — same gate
    // the storefront uses to drop the line.
    const demoAdminFeeEntitled = await hasFeature(tenantId, FEATURES.STORE_ADMIN_FEE);
    const demoRuleError = (await hasFeature(tenantId, FEATURES.STORE_SMART_CHECKOUT))
      ? checkoutRulesViolation(
          config,
          demoProducts,
          p.items,
          clientFee,
          demoAdminFeeEntitled ? (activeAdminFee(config.adminFee, itemsSubtotal(p.items))?.amount ?? 0) : 0,
        )
      : null;
    if (demoRuleError) return { error: demoRuleError };
    // Group Buy Rules (incl. Order Ratio Control) — entitlement-gated on
    // GB_RULES, re-applied server-side so a stale/tampered client can't bypass a
    // blocking (strict / auto_add) ratio floor. Warn mode never rejects here.
    const demoGbRuleError = (await hasFeature(tenantId, FEATURES.GB_RULES))
      ? groupBuyViolation(config, p.items, demoProducts)
      : null;
    if (demoGbRuleError) return { error: demoGbRuleError };
    p.adminFee = demoAdminFeeEntitled
      ? (activeAdminFee(config.adminFee, itemsSubtotal(p.items)) ?? undefined)
      : undefined;
    // Shipping fee + courier — re-derived from the tenant's shipping locations,
    // never trusted from the client (same authority as the admin fee).
    stampShipping(config, p, demoProducts, demoPromo);
    const demoNeedleError = await stampNeedle(config, p, tenantId);
    if (demoNeedleError) return { error: demoNeedleError };
    // Discount — re-derived from the tenant's promo codes by the applied code,
    // never trusted from the client. Rejected (not silently dropped) when the
    // code is no longer valid, so the customer never pays a higher total than
    // the one they saw.
    const demoDiscountError = stampDiscount(config, p, demoPromo.campaignWindow);
    if (demoDiscountError) return { error: demoDiscountError };
    // QR PH processing fee — re-derived from the tenant's tagged payment method,
    // after the fees/discount above because it is charged on their sum. Same
    // entitlement gate the storefront used to decide whether to SHOW the line.
    const demoPaymentFeeError = stampPaymentFee(
      config,
      p,
      await hasFeature(tenantId, FEATURES.STORE_QRPH_FEE),
      clientPaymentFee,
    );
    if (demoPaymentFeeError) return { error: demoPaymentFeeError };
    // Group-buy on-hand gate — reject paused on-hand products, matching the cart.
    const demoGbOnHand = await groupBuyOnHandViolation(config, tenantId, slug, p.items, demoProducts);
    if (demoGbOnHand) return { error: demoGbOnHand };
    // (Group-buy attribution already ran above, before re-pricing.)
    // Server-authoritative, per-tenant number (file-backed analogue of orderSeq).
    const orderNumber = nextDemoOrderNumber(slug);
    const saved: Order = { ...p, id, orderNumber };
    addDemoStoreOrder(slug, saved);
    // Genuinely-new order (the idempotent retry returned above) → count the code.
    await incrementPromoUsage(tenantId, slug, saved.discount?.code);
    return { ok: true, order: saved };
  }

  try {
    // A retry of a draft that already placed an order returns it BEFORE
    // validation: a referral code, voucher or store credit it used is spent
    // by that very order, so re-checking the code would wrongly refuse it.
    if (p.id && p.discount?.code) {
      const existing = await withTenant(tenantId, (db) =>
        // trash-exempt: same rule as createStorefrontOrder's fast path.
        db.storefrontOrder.findFirst({ where: { clientId: p.id } }),
      );
      if (existing) return { ok: true, order: dbOrderToStorefront(existing as DbOrderRow) };
    }
    const checked = await validateLiveOrder(tenantId, p, clientFee, clientPaymentFee);
    if ("error" in checked) return checked;
    const { config, slug } = checked;

    // A signed-in shopper's order lands in their account (My Account). Read
    // from the httpOnly session only — never from the payload — and only while
    // the feature is granted. Fails closed to a guest order, never to an error.
    // An app shopper (lib/auth/app-shopper-scope.ts) IS an account, so their
    // order links whether or not the website feature is on.
    const account =
      currentAppShopperScope() !== null ||
      (await hasFeature(tenantId, FEATURES.STORE_CUSTOMER_ACCOUNTS))
        ? await getSignedInCustomer(tenantId)
        : null;
    const { row, created } = await createStorefrontOrder(
      tenantId,
      p,
      account?.id ?? null,
      checked.gbScope,
      checked.rewardHold,
    );
    const placed = dbOrderToStorefront(row as DbOrderRow);
    // Only count the code on a genuinely-new row — an idempotent retry that
    // returned the already-stored order must not double-count.
    if (created) {
      await incrementPromoUsage(tenantId, slug, p.discount?.code);
      // Emit order_placed to the tenant's PostHog (entitled + connected only) so
      // their checkout workflow can email the customer. Fire-and-forget after the
      // response — never blocks or breaks checkout. Stamped with the tenant's
      // branding so one PostHog email template renders every store's identity.
      const emailBrand = buildEmailBrand(config, storefrontOrigin(slug));
      after(() =>
        capturePostHogEvent(tenantId, buildOrderPlacedPayload(placed, emailBrand), placed.date),
      );
      // Same fire-and-forget hand-off, but the store OWNER's "you received an
      // order" alert: entitlement + owner-toggle gated inside, delivered via the
      // same PostHog Messaging so the admin's email carries the store's branding.
      after(() => sendAdminOrderNotification(tenantId, placed, emailBrand, config));
      // The chat sibling of that email: push the same order into the tenant's
      // own Telegram bot, where a linked recipient can confirm it on the spot.
      // Same total/silent contract — every gate lives inside.
      after(() => sendTelegramOrderAlert(tenantId, placed, config.currency));
      // And the phone: the Pepweb Admin app's new-order push. Idempotent per
      // order and re-authorises every recipient inside; never throws.
      const storeName = typeof config.name === "string" && config.name.trim() ? config.name : (slug ?? "");
      const pushOrder = {
        id: placed.id,
        orderNumber: placed.orderNumber,
        total: computeOrderTotals(placed).total,
        itemCount: itemCount(placed),
      };
      after(() => notifyNewOrder(tenantId, pushOrder, storeName, config.currency));
    }
    return { ok: true, order: placed };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't place the order." };
  }
}

// ── Quote — PUBLIC (the Pepweb app's checkout total) ─────────────────────────

/**
 * Price an order exactly as placeStorefrontOrderAction would — the same live
 * path (validateLiveOrder): re-price, shipping, admin fee, promo, QR PH fee and
 * every blocking rule — WITHOUT writing it, counting the promo code or firing
 * any hook. The app never computes a total itself; its checkout shows this.
 * PUBLIC like placement (it reveals nothing the storefront doesn't already
 * show); the tenant comes from the host or the app shopper scope.
 */
export async function quoteStorefrontOrderAction(input: unknown): Promise<QuoteResult> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { error: "Store not found." };
  if (await isStorefrontActionBlocked(tenantId)) return { error: STOREFRONT_BLOCKED_MESSAGE };
  if (isDemoMode()) return { error: "Quotes aren't available in demo mode." };

  const p = normalizeOrderInput(input);
  if (!p.items.length) return { error: "Your cart is empty." };
  const raw = (input ?? {}) as Record<string, unknown>;

  try {
    const checked = await validateLiveOrder(tenantId, p, raw.adminFee, raw.paymentFee);
    if ("error" in checked) return checked;
    const totals = computeOrderTotals(p);
    return {
      ok: true,
      quote: {
        items: p.items,
        subtotal: totals.subtotal,
        shippingFee: totals.shipping,
        courier: p.courier,
        adminFee: p.adminFee ?? null,
        paymentFee: p.paymentFee ?? null,
        discount: p.discount ?? null,
        total: totals.total,
        invoice: checked.invoice,
        raffle: p.raffle ? { earned: p.raffle.earned, bought: p.raffle.bought } : null,
      },
    };
  } catch {
    // Generic on purpose: this answers anonymous callers, and a DB error's
    // message can echo query arguments.
    return { error: "Couldn't price the order. Please try again." };
  }
}

/**
 * Will this cart's admin fee be waived for this buyer? The checkout asks before
 * showing the payment step, so a group-buy member topping up an order sees the
 * total they will really be charged (no second fee) BEFORE they pay. Placement
 * re-decides with the same rule (adminFeeAlreadyPaid), so this is display only.
 * Any failure answers "not waived": the customer then sees the full fee, never
 * a total lower than the one placement would charge.
 */
export async function adminFeeWaivedAction(input: unknown): Promise<{ waived: boolean }> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId || isDemoMode()) return { waived: false };
  try {
    const { branding } = await getTenantContext(tenantId);
    const config = (branding?.config ?? {}) as Record<string, unknown>;
    if (!normalizeAdminFee(config.adminFee).oncePerGroupBuy) return { waived: false };
    const p = normalizeOrderInput(input);
    if (!p.items.length) return { waived: false };
    await stampGroupBuy(p, tenantId, (await getTenantSlug()) ?? tenantId);
    return { waived: await adminFeeAlreadyPaid(tenantId, config, p) };
  } catch {
    return { waived: false };
  }
}

/**
 * Create the order with a SERVER-generated, per-tenant order number. The number
 * is RESERVED in its own committed transaction (the atomic Tenant.orderSeq
 * increment, or a random-code probe), then the row is created in a second
 * transaction. Keeping the reservation separate is deliberate: it means a
 * committed orderSeq advance SURVIVES a failed create, so a retry always gets a
 * strictly HIGHER number and can never re-collide — whereas folding both into
 * one transaction would roll the increment back on a unique-collision and retry
 * the very same number forever (e.g. against a legacy client-minted code that
 * still occupies that slot). Like a database sequence, this can leave gaps when
 * a create fails, which is harmless; what matters is that two orders never share
 * a number and every stored row carries a consumed number. Any client-supplied
 * orderNumber is ignored — the server is the sole authority.
 *
 * Idempotency: the checkout draft id is stored as `clientId` under
 * @@unique([tenantId, clientId]). If a write COMMITTED but the response was lost
 * and the buyer retried, the same clientId returns the already-stored order
 * instead of creating a duplicate (the "await + keep cart on failure" flow would
 * otherwise turn an ambiguous timeout into a second order).
 */
async function createStorefrontOrder(
  tenantId: string,
  p: Order,
  customerAccountId: string | null,
  gbScope: BunuanScope = null,
  rewardHold: RewardHold | null = null,
  attempts = 8,
) {
  const clientId = p.id || undefined;

  // Fast path: this exact submission is already stored (a retry) → return it.
  // @@unique([tenantId, clientId]) still counts a trashed row, so filtering one
  // out here would turn a retry into a unique-constraint error on a draft the
  // buyer already paid for. Returning the trashed row is right: the order
  // exists, and whether the owner has since binned it is not the buyer's
  // problem.
  if (clientId) {
    const existing = await withTenant(tenantId, (db) =>
      // trash-exempt: sees trashed rows on purpose — see above.
      db.storefrontOrder.findFirst({ where: { clientId } }),
    );
    if (existing) return { row: existing, created: false };
  }

  for (let attempt = 0; attempt < attempts; attempt++) {
    const orderNumber = await withTenant(tenantId, (db) =>
      generateStorefrontOrderNumber(db, tenantId, p.groupBuyId ?? null),
    );
    try {
      const { row, roundClosed } = await withTenant(tenantId, async (db) => {
        // Bunuan time: lock the round, recount, refuse what no longer fits
        // (throws BunuanCapError → the whole insert rolls back).
        const hold = await enforceBunuanCap(db, tenantId, p, gbScope);
        const created = await db.storefrontOrder.create({
          data: { ...orderToDbCreate(tenantId, p), orderNumber, clientId, customerAccountId },
        });
        // Referral / voucher / store credit: claimed in the same transaction,
        // so a reward used up meanwhile rolls this order back (RewardClaimError).
        if (rewardHold) await claimRewardInTx(db, tenantId, rewardHold, created.id);
        // …and the order that fills the last kit closes the round.
        return { row: created, roundClosed: hold ? await finishBunuanOrder(db, tenantId, hold, created) : false };
      });
      revalidateOrders(tenantId);
      if (roundClosed) revalidateGroupBuys(tenantId);
      return { row, created: true };
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") {
        // The collision is on one of two unique keys:
        //  • (tenantId, clientId) — a concurrent/earlier attempt for this same
        //    draft already won the race → that row IS this order (idempotent).
        if (clientId) {
          const existing = await withTenant(tenantId, (db) =>
            // trash-exempt: the unique key counts trashed rows, so this probe
            // has to see them too — same reason as the fast path above.
            db.storefrontOrder.findFirst({ where: { clientId } }),
          );
          if (existing) return { row: existing, created: false };
        }
        //  • (tenantId, orderNumber) — a legacy code occupies this slot or a
        //    random code hit; reserve a fresh, higher number next iteration.
        if (attempt < attempts - 1) continue;
      }
      throw e;
    }
  }
  throw new Error("Couldn't allocate a unique order number. Please try again.");
}

// ── Track order — PUBLIC (lookup by order number) ────────────────────────────

export type { TrackedOrder };
export type TrackOrderResult =
  | { ok: true; order: TrackedOrder }
  | { ok: true; order: null }
  | { error: string };

/**
 * Look up an order's fulfillment status by its order number (the code the buyer
 * was given at checkout). PUBLIC, tenant-scoped to the request host, and
 * deliberately returns only non-sensitive status/tracking fields — never the
 * customer PII or proof — since the order number is the only "key".
 */
export async function trackStorefrontOrderAction(orderNumber: unknown): Promise<TrackOrderResult> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { error: "Store not found." };
  if (await isStorefrontActionBlocked(tenantId)) return { error: STOREFRONT_BLOCKED_MESSAGE };
  const code = str(orderNumber, 64).trim();
  if (!code) return { ok: true, order: null };

  const pick = toTrackedOrder;
  const matches = (o: Order) =>
    (o.orderNumber || "").toUpperCase() === code.toUpperCase() ||
    o.id.toUpperCase() === code.toUpperCase();

  // A trashed order reads as "not found" — the same answer the buyer got when
  // deleting was a hard DELETE. Restoring it makes the code work again.
  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const found = activeOrders(getDemoStoreOrders(slug)).find(matches);
    return { ok: true, order: found ? pick(found) : null };
  }

  try {
    const row = await withTenant(tenantId, (db) =>
      db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, orderNumber: code } }),
    );
    return { ok: true, order: row ? pick(dbOrderToStorefront(row as DbOrderRow)) : null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't look up the order." };
  }
}

// ── Admin: list ───────────────────────────────────────────────────────────────

/**
 * The tenant's storefront orders, newest first, for the admin Orders screen.
 *
 * `scope` picks which half: the working list ("active", the default and what
 * every existing caller gets) or the trash. Defaulting to active is what keeps
 * the Analytics and Dashboard screens correct without touching them — a trashed
 * order must not reach a revenue figure.
 */
// The whole list is cached once per tenant (lib/orders/order-list-cache.ts) and
// shared with the app's Insights / Customers, so neither re-reads every row.
export async function listStorefrontOrdersAction(scope?: unknown): Promise<ListOrdersResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const tenantId = ctx.tenantId;
  const view: TrashScope = normalizeTrashScope(scope);

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const all = getDemoStoreOrders(slug);
    return { ok: true, orders: view === "trash" ? trashedOrders(all) : activeOrders(all) };
  }

  try {
    return { ok: true, orders: await loadOrderList(tenantId, view) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't load orders." };
  }
}

// ── Admin: update (status / payment / tracking) ───────────────────────────────

type OrderPatch = {
  status?: Order["status"];
  paymentStatus?: Order["paymentStatus"];
  courier?: string;
  trackingNumber?: string;
  shippingNote?: string;
};

function cleanPatch(input: unknown): Prisma.StorefrontOrderUpdateInput {
  const o = (input ?? {}) as OrderPatch;
  const data: Prisma.StorefrontOrderUpdateInput = {};
  if (isOrderStatus(o.status)) data.status = o.status;
  if (o.paymentStatus === "paid" || o.paymentStatus === "pending") data.paymentStatus = o.paymentStatus;
  if (typeof o.courier === "string") data.courier = o.courier.slice(0, 120);
  if (typeof o.trackingNumber === "string") data.trackingNumber = o.trackingNumber.slice(0, 120);
  if (typeof o.shippingNote === "string") data.shippingNote = o.shippingNote.slice(0, 500);
  return data;
}

/** Patch one order's status/payment/tracking fields (store admin only). */
export async function updateStorefrontOrderAction(
  id: unknown,
  patch: unknown,
): Promise<UpdateOrderResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const tenantId = ctx.tenantId;

  const orderId = str(id, 64);
  if (!orderId) return { error: "Missing order id." };
  const data = cleanPatch(patch);

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const list = getDemoStoreOrders(slug);
    const i = list.findIndex((x) => x.id === orderId);
    // A trashed order is out of the fulfilment flow entirely — editing one
    // would let a deleted order be confirmed and quietly deduct stock.
    if (i < 0 || isTrashed(list[i])) return { error: "Order not found." };
    const newStatus = data.status as Order["status"] | undefined;
    // Same per-order decision the DB path and the bulk action use: append a
    // journey event only on a real change, and learn the inventory move.
    const plan = newStatus
      ? planStatusChange(
          {
            status: list[i].status,
            statusHistory: normalizeStatusHistory(list[i].statusHistory),
            imported: list[i].imported,
          },
          newStatus,
          new Date().toISOString(),
        )
      : null;
    const next: Order = {
      ...list[i],
      ...(data.status ? { status: data.status as Order["status"] } : {}),
      ...(data.paymentStatus ? { paymentStatus: data.paymentStatus as Order["paymentStatus"] } : {}),
      ...(data.courier !== undefined ? { courier: data.courier as string } : {}),
      ...(data.trackingNumber !== undefined ? { trackingNumber: data.trackingNumber as string } : {}),
      ...(data.shippingNote !== undefined ? { shippingNote: data.shippingNote as string } : {}),
      statusHistory: plan ? plan.statusHistory : normalizeStatusHistory(list[i].statusHistory),
    };
    const updated = list.map((x, j) => (j === i ? next : x));
    saveDemoStoreOrders(slug, updated);
    // Confirmed → deduct the line items from the demo product set;
    // cancelled after a deduction → put them back.
    const move = plan?.move ?? null;
    if (move) {
      const products =
        getDemoStoreProducts(slug) ??
        getDemoProducts(slug).map((dp) =>
          dbProductToStorefront(dp as unknown as DbProductRowMap, demoDisplaySymbol(slug)),
        );
      saveDemoStoreProducts(slug, adjustProductStock(products, next.items, move));
      revalidateTenant(slug, slug);
    }
    return { ok: true, order: next };
  }

  try {
    // One engine, two doors. The store admin arrives here with a cookie session;
    // the tenant's Telegram bot arrives at the webhook route with a linked
    // recipient's button press. Both then run the SAME transaction, so
    // stock deduction, the journey event and the customer's status email can
    // never drift between them. Authorization stays out there, where it differs.
    const slug = await getTenantSlug();
    const res = await applyOrderStatusChange(
      tenantId,
      orderId,
      data as Prisma.StorefrontOrderUpdateInput & { status?: Order["status"] },
      slug,
    );
    if (!res.ok) return { error: res.error };
    return { ok: true, order: res.order };
  } catch (e) {
    return { error: orderActionError(e, "Couldn't update the order.") };
  }
}

/**
 * Record which chat the buyer reached the store on (WhatsApp number or Telegram
 * @username / number) — or clear it with `null`. Store admin only (Orders
 * permission). Merged into the order's customer JSON; touches nothing else, so
 * it never moves stock, the journey, or notifies anyone.
 */
export async function setOrderBuyerChannelAction(
  id: unknown,
  channel: unknown,
): Promise<UpdateOrderResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const orderId = str(id, 64);
  if (!orderId) return { error: "Missing order id." };
  // Fail closed: the card only renders when granted, but the action is public API.
  if (!(await hasFeature(ctx.tenantId, FEATURES.STORE_BUYER_CONTACT))) {
    return { error: "Buyer contact isn't turned on for this store." };
  }
  const parsed = parseBuyerChannelInput(channel);
  if (!parsed.ok) return { error: parsed.error };

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? ctx.tenantId;
    const list = getDemoStoreOrders(slug);
    const i = list.findIndex((x) => x.id === orderId);
    if (i < 0 || isTrashed(list[i])) return { error: "Order not found." };
    const next: Order = { ...list[i], customer: withBuyerChannel(list[i].customer, parsed.value) };
    saveDemoStoreOrders(slug, list.map((x, j) => (j === i ? next : x)));
    return { ok: true, order: next };
  }

  try {
    const res = await applyOrderStatusChange(ctx.tenantId, orderId, {}, await getTenantSlug(), {
      buyerChannel: parsed.value,
    });
    if (!res.ok) return { error: res.error };
    return { ok: true, order: res.order };
  } catch (e) {
    return { error: orderActionError(e, "Couldn't save the buyer's contact.") };
  }
}

// ── Admin: edit an order (items, customer, address) ─────────────────────────
//
// The website door into lib/orders/order-edit.server.ts — the same engine the
// app's /orders/:id/edit route runs. Orders permission, like every other write.

export type OrderEditContextResult =
  | { ok: true; mode: OrderEditMode; reason: string | null; updatedAt: string | null }
  | { error: string };

const editActorOf = (actor: { kind: string; id?: string }) =>
  actor.kind === "owner" ? "owner" : `staff:${actor.id ?? ""}`;

/** Opened by the editor: how the lines may change + the version to save against. */
export async function getOrderEditContextAction(id: unknown): Promise<OrderEditContextResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const orderId = str(id, 64);
  if (!orderId) return { error: "Missing order id." };
  if (isDemoMode()) return { ok: true, mode: "free", reason: null, updatedAt: null };
  try {
    const row = await withTenant(ctx.tenantId, (db) =>
      db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id: orderId } }),
    );
    if (!row) return { error: "Order not found." };
    const info = await resolveOrderEditMode(ctx.tenantId, dbOrderToStorefront(row as DbOrderRow));
    return { ok: true, ...info, updatedAt: row.updatedAt.toISOString() };
  } catch (e) {
    return { error: orderActionError(e, "Couldn't open the order editor.") };
  }
}

/**
 * Add / change / remove an order's items and fix the customer's contact or
 * address. `expectedUpdatedAt` (from getOrderEditContextAction) refuses the
 * save if someone else changed the order in the meantime.
 */
export async function editStorefrontOrderAction(
  id: unknown,
  edit: unknown,
  expectedUpdatedAt?: unknown,
): Promise<UpdateOrderResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const orderId = str(id, 64);
  if (!orderId) return { error: "Missing order id." };

  if (isDemoMode()) {
    const parsed = parseOrderEdit(edit);
    if (!parsed.ok) return { error: parsed.error };
    const slug = (await getTenantSlug()) ?? ctx.tenantId;
    const list = getDemoStoreOrders(slug);
    const i = list.findIndex((x) => x.id === orderId);
    if (i < 0 || isTrashed(list[i])) return { error: "Order not found." };
    const products =
      getDemoStoreProducts(slug) ??
      getDemoProducts(slug).map((dp) => dbProductToStorefront(dp as unknown as DbProductRowMap, demoDisplaySymbol(slug)));
    const res = applyOrderEdit(list[i], parsed.input, products, new Date().toISOString());
    if (!res.ok) return { error: res.error };
    const next: Order = res.result.linesChanged
      ? { ...res.result.order, storeEditedAt: new Date().toISOString() }
      : res.result.order;
    saveDemoStoreOrders(slug, list.map((x, j) => (j === i ? next : x)));
    return { ok: true, order: next };
  }

  try {
    const res = await saveOrderEdit(ctx.tenantId, orderId, edit, {
      expectedUpdatedAt: typeof expectedUpdatedAt === "string" ? expectedUpdatedAt : null,
      actor: editActorOf(ctx.actor as { kind: string; id?: string }),
      slug: await getTenantSlug(),
    });
    if (!res.ok) return { error: res.error };
    return { ok: true, order: res.order };
  } catch (e) {
    return { error: orderActionError(e, "Couldn't save the order.") };
  }
}

// ── Admin: trash / restore / purge ──────────────────────────────────────────
//
// Deleting an order is reversible. The admin's delete SOFT-deletes (stamps
// deletedAt); the Trash view lists what was removed; Restore puts it back; and
// only the owner can destroy a row for good — and only one already in the
// trash. See lib/orders/trash for the shared rules, and note what NONE of these
// three do: move stock. A hard delete never restocked either, because the goods
// left the shelf when the order was confirmed; the trip through the trash is
// bookkeeping, not fulfilment.

/** Sanitize an untrusted id list from the admin client. */
function cleanTrashIds(ids: unknown): string[] {
  return Array.isArray(ids)
    ? ids.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, MAX_TRASH_IDS)
    : [];
}

/**
 * Move one or more of the tenant's orders to the trash (store admin only).
 * They leave every list, count and report immediately — the same disappearance
 * the old hard delete produced — but the rows survive for Restore.
 */
export async function trashStorefrontOrdersAction(ids: unknown): Promise<DeleteOrdersResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const tenantId = ctx.tenantId;

  const list = cleanTrashIds(ids);
  if (!list.length) return { ok: true };
  const now = new Date();

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const target = new Set(list);
    saveDemoStoreOrders(
      slug,
      getDemoStoreOrders(slug).map((o) =>
        target.has(o.id) && !isTrashed(o) ? { ...o, deletedAt: now.toISOString() } : o,
      ),
    );
    return { ok: true };
  }

  try {
    await withTenant(tenantId, (db) =>
      db.storefrontOrder.updateMany({
        // Scoped to live orders so re-trashing an already-trashed one can't
        // reset its timestamp and push it back up the Trash list.
        where: { ...ACTIVE_ORDERS_WHERE, id: { in: list } },
        data: { deletedAt: now },
      }),
    );
    revalidateOrders(tenantId);
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't move the orders to the trash." };
  }
}

/**
 * Put trashed orders back (store admin only). The order returns exactly as it
 * was — same status, same journey, same totals — because nothing about it was
 * ever changed except the deletedAt stamp.
 */
export async function restoreStorefrontOrdersAction(ids: unknown): Promise<DeleteOrdersResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const tenantId = ctx.tenantId;

  const list = cleanTrashIds(ids);
  if (!list.length) return { ok: true };

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const target = new Set(list);
    saveDemoStoreOrders(
      slug,
      getDemoStoreOrders(slug).map((o) => {
        if (!target.has(o.id) || !isTrashed(o)) return o;
        const { deletedAt: _removed, ...restored } = o;
        return restored;
      }),
    );
    return { ok: true };
  }

  try {
    await withTenant(tenantId, (db) =>
      db.storefrontOrder.updateMany({
        where: { ...TRASHED_ORDERS_WHERE, id: { in: list } },
        data: { deletedAt: null },
      }),
    );
    revalidateOrders(tenantId);
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't restore the orders." };
  }
}

/**
 * Destroy trashed orders for good (store OWNER only).
 *
 * Two guards, both load-bearing. Owner-only, because a trash the same hand can
 * empty is not a safety net — staff can delete and restore, but only the owner
 * can make it final. And the delete is scoped to rows ALREADY trashed, so no id
 * list, however it was crafted or however stale the client's selection is, can
 * reach a live order through this path.
 */
export async function purgeStorefrontOrdersAction(ids: unknown): Promise<DeleteOrdersResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  if (ctx.actor.kind !== "owner") {
    return { error: "Only the store owner can delete orders permanently." };
  }
  const tenantId = ctx.tenantId;

  const list = cleanTrashIds(ids);
  if (!list.length) return { ok: true };

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const target = new Set(list);
    saveDemoStoreOrders(
      slug,
      getDemoStoreOrders(slug).filter((o) => !(target.has(o.id) && isTrashed(o))),
    );
    return { ok: true };
  }

  try {
    await withTenant(tenantId, (db) =>
      db.storefrontOrder.deleteMany({ where: { ...TRASHED_ORDERS_WHERE, id: { in: list } } }),
    );
    revalidateOrders(tenantId);
    // Gone for good: a referral it carried is void and what it spent returns.
    after(() => settleReferrals(tenantId));
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't delete the orders." };
  }
}

// ── Admin: bulk status change ─────────────────────────────────────────────────

/**
 * How many orders one write transaction may carry.
 *
 * Every tenant DB call runs inside a withTenant() interactive transaction over
 * a pooled connection, capped at 20s. A round trip on that path was measured at
 * ~320ms against live data, and a chunk costs roughly
 * `1 + chunkSize + 1 + productsTouched` round trips — so 20 keeps a chunk near
 * 10s, comfortably inside the cap while still cutting the number of
 * transactions by an order of magnitude versus one per order.
 */
const BULK_STATUS_CHUNK = 20;

/** Split a selection into fixed-size chunks, preserving order. */
function chunkOrders<T>(rows: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * Turn a failure into something a store owner can act on.
 *
 * Prisma's transaction-timeout error (P2028) reads "Transaction not found.
 * Transaction ID is invalid, refers to an old closed transaction…" — internals
 * that used to land verbatim in an alert() in the store admin. The owner can
 * act on "select fewer orders"; they can do nothing with a transaction id.
 */
function orderActionError(e: unknown, fallback: string): string {
  if (isTransactionTimeout(e)) {
    return "That took too long to save. Please select fewer orders and try again.";
  }
  return e instanceof Error && e.message ? e.message : fallback;
}

/**
 * Move many of the tenant's orders to one status in a single action (store admin
 * only). Reuses the SAME per-order decision as updateStorefrontOrderAction
 * (planStatusChange, via planBulkStatusChange): a journey event is appended only
 * on a real change, and inventory deducts on confirm / restocks on cancel —
 * never twice. Orders already at the target status are skipped, so the count
 * reflects genuine changes only.
 */
export async function bulkUpdateStorefrontOrderStatusAction(
  ids: unknown,
  status: unknown,
): Promise<BulkUpdateStatusResult> {
  const ctx = await requireStaffPermission("orders");
  if (!ctx) return { error: "Not signed in to the store admin." };
  const tenantId = ctx.tenantId;

  if (!isOrderStatus(status)) return { error: "Invalid status." };
  const list = cleanIdList(ids);
  if (!list.length) return { ok: true, changed: 0 };

  const now = new Date().toISOString();

  if (isDemoMode()) {
    const slug = (await getTenantSlug()) ?? tenantId;
    const target = new Set(list);
    let products =
      getDemoStoreProducts(slug) ??
      getDemoProducts(slug).map((dp) => dbProductToStorefront(dp as unknown as DbProductRowMap, demoDisplaySymbol(slug)));
    let changed = 0;
    let stockMoved = false;
    const nextOrders = getDemoStoreOrders(slug).map((o) => {
      // Trashed orders are skipped, not just filtered out of the map: they have
      // to stay in the saved list, and confirming one would deduct stock for an
      // order the owner has deleted.
      if (!target.has(o.id) || isTrashed(o)) return o;
      const plan = planStatusChange(
        {
          status: o.status,
          statusHistory: normalizeStatusHistory(o.statusHistory),
          imported: o.imported,
        },
        status,
        now,
      );
      if (!plan.changed) return o;
      changed++;
      if (plan.move) {
        products = adjustProductStock(products, o.items, plan.move);
        stockMoved = true;
      }
      return { ...o, status: plan.status, statusHistory: plan.statusHistory };
    });
    if (changed > 0) saveDemoStoreOrders(slug, nextOrders);
    if (stockMoved) {
      saveDemoStoreProducts(slug, products);
      revalidateTenant(slug, slug);
    }
    return { ok: true, changed };
  }

  try {
    // Read the whole selection once, outside the write transactions.
    const selected = await withTenant(tenantId, (db) =>
      db.storefrontOrder.findMany({
        where: { ...ACTIVE_ORDERS_WHERE, id: { in: list } },
      }),
    );
    // A cancelled order that used a discount code may have given back a
    // referral reward; re-opening it has to re-claim that reward one order at
    // a time (applyOrderStatusChange), so the bulk move leaves it alone.
    const rewardReopen =
      status !== "cancelled" && (await hasFeature(tenantId, FEATURES.STORE_REFERRALS))
        ? (r: (typeof selected)[number]) =>
            r.status === "cancelled" && !!(r.discount as { code?: unknown } | null)?.code
        : () => false;
    const rows = selected.filter((r) => !rewardReopen(r));
    const skippedReopen = selected.length - rows.length;
    const byId = new Map(rows.map((r) => [r.id, r]));

    const applied: BulkStatusChanged[] = [];
    let moved = false;
    // A chunk failure does NOT discard what earlier chunks already committed —
    // those orders really did change, so their emails must still go out and the
    // catalog must still be revalidated. The failure is held here and reported
    // after that work, never instead of it.
    let failure: unknown = null;

    // Persist in chunks, one transaction per chunk. Each transaction costs
    // 1 set_config + (orders in chunk) writes + 1 product read + (products
    // touched) writes, so its duration is bounded no matter how large the
    // owner's selection is. Chunking trades all-or-nothing across the whole
    // selection for a bounded transaction: what stays atomic is the pair that
    // matters — an order's status change and its stock movement never separate.
    for (const chunk of chunkOrders(rows, BULK_STATUS_CHUNK)) {
      const plan = planBulkStatusChange(
        chunk.map((r) => ({
          id: r.id,
          status: r.status as Order["status"],
          statusHistory: normalizeStatusHistory(r.statusHistory),
          imported: r.imported,
          // What survived Ligwak — ligwak'd vials were restocked at the lock.
          items: stockItems(r.items),
        })),
        status,
        now,
      );
      if (plan.writes.length === 0) continue;

      try {
        const written = await withTenant(tenantId, async (db) => {
          for (const w of plan.writes) {
            await db.storefrontOrder.updateMany({
              where: { ...ACTIVE_ORDERS_WHERE, id: w.id },
              data: {
                status: w.status,
                statusHistory: w.statusHistory as unknown as Prisma.InputJsonValue,
              },
            });
          }
          return applyOrderStockMovesBatched(stockMoveDb(db), plan.stockMoves);
        });

        if (written > 0) moved = true;
        applied.push(...plan.changed);
      } catch (e) {
        // Stop here rather than pressing on: whatever slowed this chunk down
        // (or dropped it) will very likely take the next one too.
        failure = e;
        break;
      }
    }

    const slug = await getTenantSlug();
    if (applied.length > 0) {
      // Resolve branding once, then emit one order_status_changed per genuinely
      // changed order (fire-and-forget) so the tenant's PostHog workflow can email
      // each customer — same event the single-order update emits.
      //
      // The order handed to the payload is rebuilt from the row we already read
      // plus the status/journey we just computed — never re-read. That re-read
      // cost one round trip per order and is what pushed this transaction past
      // its budget in the first place.
      const { branding } = await getTenantContext(tenantId);
      const emailBrand = buildEmailBrand(
        (branding?.config ?? {}) as Record<string, unknown>,
        storefrontOrigin(slug),
      );
      for (const ch of applied) {
        const row = byId.get(ch.id);
        if (!row) continue;
        const order = dbOrderToStorefront({
          ...row,
          status: ch.status,
          statusHistory: ch.statusHistory,
        } as DbOrderRow);
        after(() =>
          capturePostHogEvent(
            tenantId,
            buildStatusChangedPayload(order, ch.prevStatus, order.status, emailBrand),
          ),
        );
        // Same order-bot DM + push the single-order update sends.
        const update = { tenantId, orderId: ch.id, statusChanged: true, prevTracking: row.trackingNumber };
        after(() => sendOrderUpdate(update));
      }
    }
    // Any stock movement → refresh the cached storefront so the catalog shows it.
    // Runs before the failure is reported: the stock of the chunks that DID
    // commit has already moved, so a stale catalog would oversell it.
    if (moved) revalidateTenant(tenantId, slug);
    if (applied.length > 0) revalidateOrders(tenantId);
    // Referral rewards follow the new statuses (issue on confirm, void on cancel).
    if (applied.length > 0) after(() => settleReferrals(tenantId));
    // Only now, with the committed work fully accounted for, surface the failure
    // — including how much of the selection actually changed.
    if (failure) return { error: bulkStatusFailureMessage(applied.length, failure) };
    if (skippedReopen > 0) {
      const n = skippedReopen === 1 ? "1 cancelled order" : `${skippedReopen} cancelled orders`;
      return {
        error: `Updated ${applied.length}. ${n} with a discount code ${skippedReopen === 1 ? "was" : "were"} left as is: re-open ${skippedReopen === 1 ? "it" : "each one"} from the order itself so its referral reward is checked.`,
      };
    }
    return { ok: true, changed: applied.length };
  } catch (e) {
    return { error: orderActionError(e, "Couldn't update the orders.") };
  }
}
