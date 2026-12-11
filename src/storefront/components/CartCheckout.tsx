"use client";

// Cart drawer + checkout. Opens from the header cart button / floating cart FAB.
// Three steps: review the cart, enter contact + shipping details, then pay —
// the customer picks a payment method, sends payment to the shown account / QR,
// and uploads proof of payment. Only then is the order placed.
//
// How it is placed depends on what the store has enabled (see checkout-handoff):
// with contact channels, one button per channel hands the order to that chat
// with a prefilled summary; with none, a single "Place order" button stores it
// and the confirmation screen becomes a thank-you pointing at the order tracker.
// When the store has no payment methods configured, the payment step is skipped
// entirely. The enabled channels and payment methods are configured by the
// store / super admin.

import { NeedleChoicePicker } from "./NeedleChoicePicker";
import { useEffect, useMemo, useRef, useState } from "react";
import { imageUrl } from "@/lib/media/image-url";
import { useStore } from "../store";
import { QtyField } from "./QtyField";
import type { ContactChannel, Order, OrderItem, PromoCode } from "../types";
import { adminFeeWaivedAction, uploadPaymentProofAction, placeStorefrontOrderAction } from "@/actions/orders";
import { getMyCheckoutDetailsAction } from "@/actions/customer-accounts";
import { classifyProofFile } from "@/lib/upload/image-file";
import { settleUpload } from "@/lib/upload/settle";
import { activeAdminFee, normalizeAdminFee } from "@/lib/storefront/admin-fee";
import { activePaymentFee, paymentFeeBase } from "@/lib/storefront/payment-fee";
import { resolveCourierBooking } from "@/lib/storefront/courier-booking";
import { findPromoCode, promoCodeError, promoDiscountAmount, promoLabel } from "@/lib/storefront/promo";
import { bestAutoVoucher, buildVoucherLadder } from "@/lib/storefront/voucher-ladder";
import {
  EMPTY_FREE_SHIPPING,
  freeShippingProgress,
  qualifiesForFreeShipping,
} from "@/lib/storefront/free-shipping";
import { PromoMeter } from "./PromoMeter";
import {
  checkoutRuleViolations,
  customerNoteLabel,
  normalizeCheckoutRules,
} from "@/lib/storefront/checkout-rules";
import {
  channelButtonLabel,
  checkoutButtonLabel,
  normalizeCheckoutButtons,
} from "@/lib/storefront/checkout-buttons";
import { CUSTOMER_NOTE_MAX } from "@/lib/orders/customer-note";
import { cartLineRoom, cartStockViolations } from "@/lib/storefront/inventory";
import { groupBuyMoqViolation } from "@/lib/storefront/gb-moq-kits";
import { normalizeGroupBuyRules, ratioViolation } from "@/lib/storefront/group-buy-rules";
import { CONFIRM_HANDOFF_KEY } from "@/lib/storefront/order-confirmation";
import { DIRECT_CONTACT_METHOD, isDirectHandoff } from "@/lib/storefront/checkout-handoff";
import { rememberRecentOrder } from "@/lib/storefront/recent-order";
import { checkoutFields } from "@/lib/storefront/checkout-fields";
import { courierNote } from "@/lib/storefront/courier-note";
import {
  forgetSavedDetails,
  mergeSavedDetails,
  recallSavedDetails,
  rememberSavedDetails,
} from "@/lib/storefront/saved-details";
import type { GroupBuyPriceScope } from "@/lib/storefront/two-ways";
import { buildWholesaleScope, wholesaleRemaining } from "@/lib/storefront/wholesale";
import {
  activeChannels,
  activePaymentMethods,
  baseProductId,
  buildOrderMessage,
  cartDisplayName,
  cartLines,
  cartTotal,
  effectiveShippingFee,
  hasFreeShippingLine,
  liveCartLines,
  channelPrefills,
  CHANNEL_LABELS,
  EMPTY_CUSTOMER,
  isResellerQty,
  resellerMinQty,
  resellerTierLabel,
  resellerUnitPrice,
  unitPrice,
  type CheckoutCustomer,
} from "../checkout";
import { STORE_CLOSED_BLOCK_MESSAGE, isStoreClosed } from "@/lib/storefront/store-status";
import { PAY_LATER_CHECKOUT_NOTE, isPayLaterCart } from "@/lib/storefront/gb-payment-mode";
import { useCustomerAccount } from "../customer-account-client";
import { applyMarketConfig } from "@/lib/storefront/intl-market";
import { marketCatalog } from "@/lib/storefront/markets";
import { reportPresence } from "@/storefront/presence";
import "./remember-details.css";
import "./cart-rewards.css";
import {
  checkRewardCodeAction,
  getMyCheckoutRewardsAction,
  type CheckoutRewards,
} from "@/actions/referrals";
import { RAFFLE_SLOT_NAME, isRaffleLive, slotsAllowed } from "@/lib/storefront/raffle";
import { RaffleCartPanel } from "./RaffleCartPanel";
import { STORE_CREDIT_CODE } from "@/lib/storefront/referrals";
import { readCapturedReferral } from "../referral-landing";

type Step = "cart" | "details" | "payment";

/** Pause after the last keystroke in the contact fields before asking the
 *  server whether the admin fee is waived (adminFeeWaivedAction). */
const FEE_WAIVER_DEBOUNCE_MS = 500;


/** Checkout fields a slots-only raffle order doesn't need. */
const ADDRESS_FIELD_KEYS: ReadonlySet<string> = new Set(["address", "barangay", "city", "province", "postal", "country"]);
export function CartCheckout({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const { cart, products, refreshProducts, couriers, setOrders, setMyOrders, setLineQty, removeLine, clearCart, toast, cartMarket } = store;
  // Dual-currency stores check each cart out on ITS market's view of the
  // checkout settings — currency, shipping rates, payment methods, admin fee
  // and promo codes (lib/storefront/intl-market). The server builds the same
  // view from the order's market, so this is display, never authority. Every
  // other store gets its settings exactly as before.
  const market = store.brand.dualMarket ? cartMarket : null;
  const view = useMemo(
    () =>
      market
        ? applyMarketConfig(
            {
              ...store.brand,
              paymentMethods: store.paymentMethods,
              shippingLocations: store.shippingLocations,
              promoCodes: store.promoCodes,
            },
            market,
          )
        : null,
    [market, store.brand, store.paymentMethods, store.shippingLocations, store.promoCodes],
  );
  const brand = view ?? store.brand;
  const paymentMethods = (view?.paymentMethods as typeof store.paymentMethods | undefined) ?? store.paymentMethods;
  const shippingLocations = (view?.shippingLocations as typeof store.shippingLocations | undefined) ?? store.shippingLocations;
  const promoCodes = (view?.promoCodes as typeof store.promoCodes | undefined) ?? store.promoCodes;
  const [step, setStep] = useState<Step>("cart");
  // Per store: a store that never emails buyers can drop the Email field.
  const fields = checkoutFields(brand, market);
  const [customer, setCustomer] = useState<CheckoutCustomer>(EMPTY_CUSTOMER);
  // A signed-in shopper (customer accounts) gets their contact fields prefilled.
  // Only EMPTY fields are filled, so nothing the buyer typed is ever overwritten.
  // The order is linked to the account server-side from the session cookie —
  // nothing here decides that.
  const account = useCustomerAccount(brand.customerAccountsEnabled === true);
  useEffect(() => {
    if (!account) return;
    setCustomer((c) => ({
      ...c,
      name: c.name || account.name,
      email: c.email || account.email,
      phone: c.phone || account.phone,
    }));
  }, [account]);
  // A returning shopper's details, remembered in a per-store cookie after their
  // last successful order (see saved-details.ts). Read after mount so SSR and
  // the first client render agree; like the account prefill, it only fills
  // EMPTY fields.
  const [rememberDetails, setRememberDetails] = useState(true);
  const [hasSavedDetails, setHasSavedDetails] = useState(false);
  // A returning shopper whose saved details are complete sees them as one
  // "Ordering as" card instead of a form to scroll through — a group-buy member
  // topping up their order shouldn't re-read eight filled fields. Edit opens the
  // form; failing validation opens it too, so a gap is never hidden.
  const [editingDetails, setEditingDetails] = useState(false);
  useEffect(() => {
    const saved = recallSavedDetails();
    if (!saved) return;
    setHasSavedDetails(true);
    setCustomer((c) => mergeSavedDetails(c, saved));
  }, []);
  // A signed-in member's details follow their ACCOUNT, not just this browser:
  // the latest order's address fills any field still empty, on any device, so a
  // group-buy top-up from a new phone is the same one-card checkout.
  const accountId = account?.email ?? null;
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    getMyCheckoutDetailsAction()
      .then((details) => {
        if (!live || !details) return;
        setCustomer((c) => mergeSavedDetails(c, details));
        if (details.address.trim()) setHasSavedDetails(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [accountId]);
  const forgetDetails = () => {
    forgetSavedDetails();
    setHasSavedDetails(false);
    setRememberDetails(false);
    setEditingDetails(true);
    setCustomer(
      account
        ? { ...EMPTY_CUSTOMER, name: account.name, email: account.email, phone: account.phone }
        : EMPTY_CUSTOMER,
    );
  };
  // The buyer's own note. Never required, never a checkout blocker — an empty
  // one simply stores "" and prints nothing anywhere downstream.
  const [customerNote, setCustomerNote] = useState("");
  // Needle size (FEATURES.STORE_NEEDLE_CHOICE). Holds the option ID; the server
  // swaps it for the owner's label at placement.
  const [needleId, setNeedleId] = useState("");
  const [touched, setTouched] = useState(false);
  // Courier + shipping location the customer picks at checkout. The customer
  // chooses a courier first; only that courier's locations are then offered, and
  // the matching fee is added to the total (see the computed values below).
  const [courierId, setCourierId] = useState("");
  const [locationId, setLocationId] = useState("");
  // Discount code the customer typed, and the validated promo it resolved to.
  // `appliedPromo` is null until a valid code is applied; the discount it grants
  // is re-derived server-side at placement (never trusted from here).
  const [discountInput, setDiscountInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);
  const [promoError, setPromoError] = useState("");
  // Customer referrals (lib/storefront/referrals): a code that isn't a store
  // promo code may be a referral code, a reward voucher or STORE-CREDIT. The
  // server resolves it (checkRewardCodeAction); `rewardKind` marks the
  // applied promo as one of those. `myRewards` = the signed-in shopper's
  // one-tap vouchers and credit.
  const [rewardKind, setRewardKind] = useState<"referral" | "voucher" | "credit" | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);
  const [myRewards, setMyRewards] = useState<CheckoutRewards | null>(null);
  // Bumped on every code check (and on remove): a server answer that comes
  // back after a newer check, or after the shopper removed the code, is
  // dropped instead of overwriting what is on screen.
  const rewardCheckRef = useRef(0);
  // True while the order is being persisted — drives the disabled/"Placing…"
  // button UI. `placingRef` is the SYNCHRONOUS counterpart: React state lags a
  // render, so two clicks in the same tick (fast double-click, or two different
  // channel buttons) would both read a stale `placing===false`; the ref flips
  // immediately and reliably rejects the second one.
  const [placing, setPlacing] = useState(false);
  const placingRef = useRef(false);
  // A persistent, visible error from the last placement attempt (usually a
  // server validation rejection). Rendered next to the channel buttons — unlike
  // the fleeting toast it survives focus changes / tab switches, so the customer
  // actually sees WHY the hand-off didn't happen instead of just bouncing back.
  const [placeError, setPlaceError] = useState("");
  // Stable idempotency key for one logical order. Kept across a failed attempt
  // so a retry returns the same stored order (server dedupes on it) instead of
  // creating a duplicate; reset on success and when the drawer (re)opens.
  const draftIdRef = useRef<string | null>(null);

  // Payment step state: chosen method, uploaded proof-of-payment image, and a
  // separate "tried to send" flag so we only surface payment errors there.
  const [methodId, setMethodId] = useState("");
  const [proof, setProof] = useState(""); // ImageKit-hosted URL of the uploaded proof
  const [proofName, setProofName] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [drag, setDrag] = useState(false);
  const [paymentTouched, setPaymentTouched] = useState(false);
  const proofRef = useRef<HTMLInputElement>(null);

  // Price the cart from the LIVE catalog, not the add-time snapshot, so an owner
  // price change is reflected the moment the catalog refreshes (the server
  // re-applies the same resolution at placement). The snapshot total is kept
  // only to detect — and gently flag — that a price moved since the item was
  // added.
  // While a group buy is live (brand.groupBuyBanner present), the group-buy
  // products ASSIGNED to that round are priced at their gbPrice — the same single
  // price the group-buy page shows and the server charges at placement (orders.ts
  // repriceItems). The scope (round's productIds, or coversAll) keeps a gb product
  // that is NOT in the live round at its regular price.
  const groupBuyScope: GroupBuyPriceScope | null = useMemo(() => {
    const b = brand.groupBuyBanner;
    return b ? { coversAll: b.coversAll, productIds: b.productIds } : null;
  }, [brand.groupBuyBanner]);
  // A market cart re-reads its lines from THAT market's catalog — the USD view
  // for International — or every refresh would put peso prices back.
  const catalog = useMemo(() => (market ? marketCatalog(products, market) : products), [market, products]);
  const lines = useMemo(() => liveCartLines(cart, catalog), [cart, catalog]);
  // Raffle promo (lib/storefront/raffle): the window ships with the brand and
  // this browser's clock decides "live". Slots ride beside the cart as one
  // virtual line the server re-prices; a slots-only cart skips shipping.
  // International carts take no part (the raffle is priced locally).
  const raffle = brand.raffle && market !== "international" && isRaffleLive(brand.raffle, true) ? brand.raffle : null;
  const canBuySlots = !!raffle && slotsAllowed(raffle, lines.length > 0);
  const slotCount = canBuySlots ? store.raffleSlots : 0;
  const slotOnly = lines.length === 0 && slotCount > 0;
  // Buying raffle slots needs the shopper to tick the raffle rules (refund if
  // the slots aren't filled, more slots on demand). Reset when slots go to 0.
  const [raffleRulesOk, setRaffleRulesOk] = useState(false);
  useEffect(() => {
    if (slotCount === 0) setRaffleRulesOk(false);
  }, [slotCount]);
  const raffleRulesMissing = slotCount > 0 && !raffleRulesOk;
  const slotsTotal = raffle ? slotCount * raffle.slotPrice : 0;
  // Pay-after-close group buy (brand.gbPaymentMode): a round cart is placed
  // without paying — no payment step, no proof — and settled after the round
  // closes. The server re-decides at placement (orders.ts stampGroupBuyInvoice);
  // this only picks the steps the customer walks through.
  const payLater = useMemo(
    () => isPayLaterCart(brand.gbPaymentMode, groupBuyScope, lines.map((l) => baseProductId(l.product))),
    [brand.gbPaymentMode, groupBuyScope, lines],
  );
  // Wholesale (MOQ) pricing is measured across the WHOLE cart, per parent
  // product: 250 Red + 250 Black + 250 Blue + 250 Yellow is 1,000 Vial Caps, not
  // four lines of 250. One scope is built here and passed to every price, badge
  // and nudge below, so the cart agrees with itself — and with the server, which
  // rebuilds the same scope from the order at placement (orders.ts).
  const wholesaleScope = useMemo(
    () => buildWholesaleScope(lines, brand.wholesalePricing === true),
    [lines, brand.wholesalePricing],
  );
  const subtotal = useMemo(
    () => cartTotal(lines, groupBuyScope, wholesaleScope),
    [lines, groupBuyScope, wholesaleScope],
  );
  // The snapshot prices the cart AS ADDED, to detect a price move. It reuses the
  // live scope deliberately: comparing a wholesale total against a retail one
  // would flag "prices updated" on every qualifying cart.
  const snapshotSubtotal = useMemo(
    () => cartTotal(cartLines(cart), groupBuyScope, wholesaleScope),
    [cart, groupBuyScope, wholesaleScope],
  );
  const pricesUpdated = cart.length > 0 && snapshotSubtotal !== subtotal;
  const channels = useMemo(() => activeChannels(brand), [brand]);
  // No channel to hand the order to. The order is still placed — on the site —
  // and the confirmation screen becomes a thank-you rather than a chat hand-off.
  // Read through the shared predicate so this drawer and that page can never
  // disagree about which regime the store is in.
  const directHandoff = useMemo(() => isDirectHandoff(brand), [brand]);
  const payMethods = useMemo(() => activePaymentMethods(paymentMethods), [paymentMethods]);
  const currency = brand.currency || lines[0]?.product.currency || "";
  // "Live now": tell the presence beacon where this shopper is (cart drawer,
  // checkout step) and what is in their cart. Display-only for the store owner.
  useEffect(() => {
    reportPresence({
      cartOpen: open,
      checkoutStep: step,
      cartItems: lines.reduce((n, l) => n + l.qty, 0),
      cartValue: subtotal,
      currency: currency || null,
    });
  }, [open, step, lines, subtotal, currency]);
  // Per-tenant admin fee (super admin toggle, branding.config.adminFee) — a flat
  // charge on top of the items. Displayed here for transparency; the AUTHORITATIVE
  // value is re-stamped server-side at placement from the same config.
  const configuredFee = useMemo(() => activeAdminFee(brand.adminFee, subtotal), [brand, subtotal]);
  // "Once per group buy" (admin-fee-once.ts): a member's add-on order in a round
  // they already paid the fee in carries none. Only the server knows their
  // earlier orders, so it is asked (adminFeeWaivedAction) once their contact is
  // typed. The answer is keyed on what it was asked about: edit the email,
  // phone or cart and the fee shows again until the server answers anew.
  const feeOncePerRound = useMemo(() => normalizeAdminFee(brand.adminFee).oncePerGroupBuy, [brand.adminFee]);
  const waiverKey = `${customer.email.trim().toLowerCase()}|${customer.phone.trim()}|${lines
    .map((l) => `${baseProductId(l.product)}:${l.qty}`)
    .join(",")}`;
  const [feeWaiver, setFeeWaiver] = useState<{ key: string; waived: boolean } | null>(null);
  const feeWaived = feeWaiver?.key === waiverKey && feeWaiver.waived;
  // A slots-only order carries no admin fee (the server clears it too).
  const adminFee = feeWaived || slotOnly ? null : configuredFee;
  // Still waiting on the server's answer for THIS contact + cart: the fee line
  // reads "Checking…" and placing waits, so a returning member never sees (or
  // pays against) a ₱250 that is about to drop to ₱0.
  const feeChecking =
    feeOncePerRound &&
    !!configuredFee &&
    !!(customer.email.trim() || customer.phone.trim()) &&
    feeWaiver?.key !== waiverKey;

  // The chosen method's NAME — what the order stores and what the server
  // re-derives the processing fee from. Declared here (rather than beside
  // `selectedMethod` further down) because the fee memo below needs it.
  const selectedMethodName = payMethods.find((m) => m.id === methodId)?.name ?? "";

  // Shipping: couriers linked to locations. A courier is offered when it's active
  // AND either it's a COD/no-location courier (Lalamove, Maxim — no location or
  // fee, the customer just pays on delivery) OR it has at least one active
  // location (a fee the customer can pick). When the store has configured none,
  // `shippingEnabled` is false and checkout behaves exactly as before — no
  // selectors, no fee — so unconfigured stores are unaffected.
  const shipCouriers = useMemo(
    () =>
      couriers.filter(
        (c) =>
          c.active &&
          (c.noLocation ||
            shippingLocations.some((l) => l.active && l.courierId === c.id)),
      ),
    [couriers, shippingLocations],
  );
  // Nothing to ship on a slots-only order.
  const shippingEnabled = shipCouriers.length > 0 && !slotOnly;
  // The active locations belonging to the selected courier.
  const courierLocations = useMemo(
    () => shippingLocations.filter((l) => l.active && l.courierId === courierId),
    [shippingLocations, courierId],
  );
  const selectedCourier = shipCouriers.find((c) => c.id === courierId);
  // A COD/no-location courier needs no location pick and carries no fee.
  const codCourier = selectedCourier?.noLocation === true;
  const selectedLocation = courierLocations.find((l) => l.id === locationId);
  // ── Promo engine (voucher ladder, free shipping over ₱X, Sale Campaign) ──
  // Each piece is an operator grant projected onto the brand; the campaign
  // arrives as a WINDOW and is checked against this browser's clock on every
  // render, so a cart left open past the end of the sale re-prices by itself.
  // Display only — placement re-derives all of it (orders.ts).
  const campaignWin = store.brand.saleCampaignWindow ?? null;
  const ladderOn = brand.voucherLadderEntitled === true;
  const freeShipRule = brand.freeShippingThreshold ?? EMPTY_FREE_SHIPPING;
  const freeShipCtx = {
    entitled: brand.freeShippingThresholdEntitled === true,
    campaignWindow: campaignWin,
  };
  const freeShipNudge = freeShippingProgress(freeShipRule, subtotal, freeShipCtx);
  const thresholdFreeShipping = qualifiesForFreeShipping(freeShipRule, subtotal, freeShipCtx);
  // The best "Show in cart" code the cart reaches, applied without typing.
  // A code the shopper typed always wins — it's their choice.
  const autoPromo = useMemo(
    () =>
      ladderOn && !appliedPromo
        ? bestAutoVoucher(promoCodes, subtotal, { currency, campaignWindow: campaignWin })
        : null,
    [ladderOn, appliedPromo, promoCodes, subtotal, currency, campaignWin],
  );
  const activePromo = appliedPromo ?? autoPromo;
  const voucherRungs = useMemo(
    () =>
      ladderOn
        ? buildVoucherLadder(promoCodes, subtotal, {
            currency,
            campaignWindow: campaignWin,
            appliedCode: activePromo?.code ?? null,
          })
        : [],
    [ladderOn, promoCodes, subtotal, currency, campaignWin, activePromo],
  );
  const cartHasFreeShipping = useMemo(
    () => hasFreeShippingLine(lines) || thresholdFreeShipping,
    [lines, thresholdFreeShipping],
  );
  const shippingBaseFee = codCourier ? 0 : selectedLocation?.price ?? 0;
  // Pay-after-close charges the round's flat fee instead of the courier's (the
  // server waives it on a signed-in shopper's add-on order).
  const flatShipping = payLater ? brand.gbPayLaterShippingFee : undefined;
  const shippingFee = slotOnly ? 0 : (flatShipping ?? effectiveShippingFee(shippingBaseFee, cartHasFreeShipping));
  const shippingWaived = flatShipping === undefined && cartHasFreeShipping && shippingBaseFee > 0;
  // Shipping is required to proceed only when the store actually offers it. A COD
  // courier just needs to be picked; a location-based one also needs a location.
  const needleChoice = brand.needleChoice?.enabled ? brand.needleChoice : null;
  const needleValid =
    !needleChoice || !needleChoice.required || needleChoice.options.some((o) => o.id === needleId);
  const courierValid =
    !shippingEnabled || (!!selectedCourier && (codCourier || !!selectedLocation));
  // The details step also needs a required needle size, so it rides the same
  // gate (and error slot) as shipping rather than adding a third.
  const shippingValid = courierValid && needleValid;
  // Tailor the prompt: a courier is always needed; a location only when the
  // chosen courier isn't COD/no-location.
  const shippingError = !courierValid
    ? !selectedCourier
      ? "Please choose a courier."
      : "Please choose a shipping location."
    : "Please choose your needle size.";
  // Discount the applied code takes off the items subtotal. Displayed here for
  // transparency; the AUTHORITATIVE amount is re-derived server-side at placement
  // from the same promoCodes config, so a tampered client can't inflate it.
  const discountAmount = useMemo(
    () => promoDiscountAmount(activePromo, subtotal),
    [activePromo, subtotal],
  );
  // QR PH processing fee. DERIVED on every render from (chosen method, current
  // base) — deliberately not state — so switching methods can never accumulate
  // it and there is no stale value to clear. Charged on what the store actually
  // collects (items − discount + shipping + admin fee), because QR PH takes its
  // cut of the whole transaction. The server re-derives the same number at
  // placement; this is only what the customer is SHOWN.
  const paymentFee = useMemo(
    () =>
      activePaymentFee(
        paymentMethods,
        selectedMethodName,
        paymentFeeBase({
          // The server charges QR PH on the slot line too.
          subtotal: subtotal + slotsTotal,
          discount: discountAmount,
          shipping: shippingFee,
          adminFee: adminFee?.amount ?? 0,
        }),
        brand.qrphFeeEntitled === true,
      ),
    [
      paymentMethods,
      selectedMethodName,
      subtotal,
      discountAmount,
      shippingFee,
      adminFee,
      brand.qrphFeeEntitled,
    ],
  );

  // The courier's booking form (a Lalamove link, say), shown while that courier
  // is selected. Null for every other courier and for a store that configured
  // none, so the card simply doesn't render.
  const courierBooking = useMemo(
    () => resolveCourierBooking(couriers, courierId, brand.courierBookingEntitled === true),
    [couriers, courierId, brand.courierBookingEntitled],
  );

  // Total never goes below zero — a discount caps at the items subtotal, but a
  // store could in theory configure a fee larger than the cart.
  const total = Math.max(
    0,
    subtotal + slotsTotal - discountAmount + (adminFee?.amount ?? 0) + shippingFee + (paymentFee?.amount ?? 0),
  );

  // Smart Cart & Checkout rules (branding.config.checkoutRules) — the cart
  // restrictions and checkout validations the owner configured, plus their
  // custom copy. Blocking violations stop the checkout here AND are re-checked
  // server-side at placement, so the gate can't be bypassed.
  const rules = useMemo(() => normalizeCheckoutRules(brand.checkoutRules), [brand.checkoutRules]);
  // The owner's own button wording (branding.config.checkoutButtons, ungated
  // copy). Blank fields fall back to the built-in labels.
  const buttons = useMemo(() => normalizeCheckoutButtons(brand.checkoutButtons), [brand.checkoutButtons]);
  const checkoutViolations = useMemo(
    () => checkoutRuleViolations(lines, catalog, brand.checkoutRules),
    [lines, catalog, brand.checkoutRules],
  );
  // Order Ratio Control — the peptide→bac-water floor, merged into the same
  // violation list so it renders (and blocks strict mode) exactly like a
  // checkout rule. Only surfaces in the cart when the owner enabled cart
  // validation; the server re-checks at placement regardless.
  const ratioV = useMemo(() => {
    const rules = normalizeGroupBuyRules(brand.groupBuyRules);
    if (!rules.validation.cart) return null;
    const v = ratioViolation(
      rules,
      lines.map((l) => ({
        // The RAW catalog name on purpose — the ratio engine classifies a line
        // by name when the owner set no explicit productClass, and that is the
        // name the owner's rules were written against. (Its regexes match on
        // substrings, so a dose suffix would classify the same; keeping the raw
        // name just means the cart and the seller's rules read one string.)
        name: l.product.name,
        qty: l.qty,
        category: l.product.category,
        sequence: l.product.sequence,
        productClass: l.product.productClass,
      })),
    );
    return v ? { rule: "ratio", message: v.message, blocking: v.blocking } : null;
  }, [lines, brand.groupBuyRules]);
  // Out-of-stock gate — the cart half. Add-to-cart already refuses a sold-out
  // item and the server re-checks at placement; this covers the gap between:
  // something that sells out WHILE it sits in the cart (the owner edits stock,
  // another customer takes the last unit, a tab left open overnight). Without
  // it the customer only learns after entering an address and uploading proof
  // of payment. `lines` is priced from the LIVE catalog, so it carries current
  // stock. Always blocking — unlike the owner's checkout rules this is not
  // subject to ruleBasedCheckout.
  const stockV = useMemo(
    () => cartStockViolations(lines, groupBuyScope),
    [lines, groupBuyScope],
  );
  // Group-buy MOQ — the round's per-customer minimum, in vials across every
  // product in the round (gb-moq-kits). Always blocking; placeStorefrontOrderAction
  // re-checks it against the round it attributes the order to.
  const moqV = useMemo(() => {
    const message = groupBuyMoqViolation(
      lines.map((l) => ({
        id: baseProductId(l.product),
        productType: l.product.productType,
        qty: l.qty,
      })),
      groupBuyScope,
      brand.groupBuyBanner?.moqVials,
    );
    return message ? { rule: "moq", message, blocking: true } : null;
  }, [lines, groupBuyScope, brand.groupBuyBanner?.moqVials]);
  const violations = useMemo(
    () => [...checkoutViolations, ...(ratioV ? [ratioV] : []), ...(moqV ? [moqV] : []), ...stockV],
    [checkoutViolations, ratioV, moqV, stockV],
  );
  // The owner closed the shop while this cart was sitting open. Kept out of
  // `violations` on purpose: that list models the owner's CHECKOUT RULES, and a
  // shut shop is not a rule about this cart — it outranks every one of them.
  // placeStorefrontOrderAction re-checks it, so this is the friendly stop, not
  // the gate.
  const storeClosed = isStoreClosed(brand.storeStatus);
  // Product rules don't apply to a slots-only cart (the server skips them too).
  const blocked = storeClosed || raffleRulesMissing || (!slotOnly && violations.some((v) => v.blocking));

  // The store collects payment up-front only when it has methods configured;
  // otherwise checkout hands off to a channel straight from the details step.
  // A pay-after-close round cart is paid later, so it skips the step too.
  const requiresPayment = payMethods.length > 0 && !payLater;
  // The super admin can turn off the mandatory proof-of-payment upload per
  // tenant (brand.requireProofOfPayment). Absent → required (historical default).
  const requiresProof = brand.requireProofOfPayment !== false;
  const selectedMethod = payMethods.find((m) => m.id === methodId);
  const paymentValid =
    !requiresPayment || (!!selectedMethod && (!requiresProof || !!proof));

  // Ask the server whether this buyer already paid the admin fee in the round
  // (see feeWaiver above). Debounced so typing a phone number fires one request.
  // Runs from the cart step too: a returning member's saved details are already
  // filled in there, so their real total shows before they reach the form.
  useEffect(() => {
    if (!open || !feeOncePerRound || !configuredFee) return;
    if (!customer.email.trim() && !customer.phone.trim()) return;
    const key = waiverKey;
    let live = true;
    const timer = setTimeout(() => {
      adminFeeWaivedAction({
        customer: { email: customer.email, phone: customer.phone },
        items: lines.map((l) => ({ productId: baseProductId(l.product), name: l.product.name, qty: l.qty })),
      })
        .then((r) => live && setFeeWaiver({ key, waived: r.waived }))
        .catch(() => live && setFeeWaiver({ key, waived: false }));
    }, FEE_WAIVER_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, feeOncePerRound, configuredFee, waiverKey, customer.email, customer.phone, lines]);

  // The "Get the app" bar (outside the storefront tree) would cover the
  // checkout button: it steps aside while the drawer is open (raffle.css rule).
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.sfOverlay = "cart";
    return () => {
      delete root.dataset.sfOverlay;
    };
  }, [open]);

  // Reset to the cart step whenever the drawer is (re)opened. A fresh open is a
  // new logical order, so clear the idempotency key and the in-flight lock.
  useEffect(() => {
    if (open) {
      // Pull the latest prices the moment the cart opens, so the customer
      // reviews and pays against the current catalog, not the add-time snapshot.
      refreshProducts();
      setStep("cart");
      setTouched(false);
      setCourierId("");
      setLocationId("");
      setDiscountInput("");
      setAppliedPromo(null);
      setPromoError("");
      setPaymentTouched(false);
      setMethodId("");
      setProof("");
      setProofName("");
      setUploadingProof(false);
      setPlacing(false);
      setPlaceError("");
      placingRef.current = false;
      draftIdRef.current = null;
    }
  }, [open, refreshProducts]);

  // Lock background scroll + close on Escape while open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const set = (key: keyof CheckoutCustomer, val: string) =>
    setCustomer((c) => ({ ...c, [key]: val }));

  // Validate the typed code against the store's promo codes and, if good, apply
  // it. Validity (active, not expired, under its usage limit, min-purchase met)
  // is shared with the server via promoCodeError, so the apply button and the
  // placement agree on whether a code is honored.
  const applyPromo = async (typed: string = discountInput) => {
    const code = typed.trim().toUpperCase();
    const check = ++rewardCheckRef.current;
    const promo = findPromoCode(promoCodes, code);
    if (promo || !brand.referralsEntitled) {
      setCheckingCode(false); // any reward check still in flight is now stale
      const err = promoCodeError(promo, subtotal, currency, new Date(), campaignWin);
      if (err || !promo) {
        setAppliedPromo(null);
        setPromoError(err ?? "That code isn't valid.");
        return;
      }
      setRewardKind(null);
      setAppliedPromo(promo);
      setPromoError("");
      return;
    }
    // Not a store promo code: ask the server whether it is a referral code,
    // a reward voucher or store credit (placement re-checks it the same way).
    setCheckingCode(true);
    const res = await checkRewardCodeAction({
      code,
      subtotal,
      currency,
      market,
      email: customer.email,
      phone: customer.phone,
      name: customer.name,
    }).catch(() => ({ error: "Couldn't check that code. Please try again." }));
    if (check !== rewardCheckRef.current) return; // a newer check or a remove won
    setCheckingCode(false);
    if ("error" in res) {
      setAppliedPromo(null);
      setPromoError(res.error);
      return;
    }
    setDiscountInput(code);
    setRewardKind(res.kind);
    setAppliedPromo(res.promo);
    setPromoError("");
  };

  const removePromo = () => {
    rewardCheckRef.current += 1;
    setCheckingCode(false);
    setAppliedPromo(null);
    setRewardKind(null);
    setDiscountInput("");
    setPromoError("");
  };

  // Referrals: the signed-in shopper's rewards for one-tap use, and the code
  // from an invite link (?ref=) filled in for them.
  useEffect(() => {
    if (!open || !brand.referralsEntitled) return;
    let alive = true;
    getMyCheckoutRewardsAction()
      .then((r) => alive && setMyRewards(r))
      // No rewards row is the safe fallback: the code box still works.
      .catch(() => alive && setMyRewards(null));
    const invited = brand.referralsLive ? readCapturedReferral() : "";
    if (invited) setDiscountInput((cur) => cur || invited);
    return () => {
      alive = false;
      // Re-read on the next open: an order or a sign-out may have changed it.
      setMyRewards(null);
    };
  }, [open, brand.referralsEntitled, brand.referralsLive]);

  // If the cart changes after a code was applied (e.g. items removed so the
  // min-purchase is no longer met), drop the now-invalid code and tell the
  // customer, so the displayed total can never claim a discount the store
  // wouldn't honor.
  useEffect(() => {
    if (appliedPromo && promoCodeError(appliedPromo, subtotal, currency, new Date(), campaignWin)) {
      setAppliedPromo(null);
      setRewardKind(null);
      setPromoError("Your discount code no longer applies to this cart.");
    }
  }, [appliedPromo, subtotal, currency, campaignWin]);

  // A slots-only order ships nothing, so the address fields are hidden and optional.
  const visibleFields = slotOnly ? fields.filter((f) => !ADDRESS_FIELD_KEYS.has(f.key)) : fields;
  const missing = visibleFields.filter((f) => f.required && !(customer[f.key] ?? "").trim());
  const detailsValid = missing.length === 0;
  const showDetailsCard = hasSavedDetails && detailsValid && !editingDetails;
  const savedAddress = [customer.address, customer.barangay, customer.city, customer.province, customer.postal]
    .map((v) => v.trim())
    .filter(Boolean)
    .join(", ");

  // Upload the proof screenshot to the tenant's ImageKit folder as soon as it's
  // picked (mirrors the product-image flow), then keep only the hosted URL —
  // never a base64 blob — so the order row stays small and the image is visible
  // in ImageKit. The order is persisted on hand-off in placeOrder().
  const handleProof = async (file: File | undefined) => {
    if (!file) return;
    // Shared with the server action, so the browser and the server can never
    // disagree about what counts as an uploadable receipt. Crucially this
    // accepts a real screenshot whose `type` the picker left blank — the case
    // that used to dead-end customers on "Please pick an image file."
    const verdict = classifyProofFile(file.name || "", file.type || "");
    if (!verdict.ok) {
      toast(verdict.reason);
      return;
    }
    setUploadingProof(true);
    // settleUpload turns a thrown action into the same { error } shape, so a
    // body-limit rejection reads as "File too large" instead of a generic
    // retry prompt that tells the customer nothing.
    const fd = new FormData();
    fd.append("file", file);
    const res = await settleUpload(() => uploadPaymentProofAction(fd));
    if ("url" in res) {
      setProof(res.url);
      setProofName(file.name || "proof");
    } else {
      toast(res.error);
    }
    setUploadingProof(false);
  };

  /**
   * Place the order. `channel` is the chat channel the customer chose, or null
   * when the store has none enabled — that store still takes the order (the
   * server has never required a channel), the customer just lands on the
   * confirmation screen as a thank-you instead of a hand-off.
   */
  async function placeOrder(channel: ContactChannel | null) {
    // Synchronous lock first (see placingRef note) — rejects a second click in
    // the same tick before any state update or await.
    if (placingRef.current) return;
    // A blocking Smart Checkout violation (e.g. the cart was edited from
    // another tab after passing the cart step) stops the hand-off — the server
    // would reject it anyway, this just fails before the chat window opens.
    const blocker = violations.find((v) => v.blocking);
    if (blocker) {
      toast(blocker.message);
      return;
    }
    placingRef.current = true;
    setPlacing(true);
    setPlaceError("");

    // One stable idempotency key per logical order, reused across retries so a
    // committed-but-unacknowledged write isn't duplicated on the next attempt.
    // The dev-only sample page (app/(tenant)/intl-local-preview) runs on a real
    // store's host with made-up products: it must never place an order.
    if (store.brand.checkoutPreviewOnly) {
      toast("Sample page. Checkout is turned off here.");
      return;
    }
    const draftId =
      draftIdRef.current ??
      (draftIdRef.current =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));

    // We deliberately do NOT pre-open a chat window here. Pre-opening
    // `about:blank` and navigating it after the awaited persist was unreliable:
    // on mobile the gesture is spent by the time the server responds (the tab
    // can't be navigated), and on desktop a server rejection closed the blank
    // tab and bounced the customer straight back to the store with no idea why.
    // Instead we persist first, then do a top-level navigation (see below) which
    // is never popup-blocked and behaves identically on every device.

    // The order NUMBER is assigned SERVER-SIDE (per tenant); `id` here is the
    // idempotency key the server stores as clientId — not the DB primary key.
    const draft: Order = {
      id: draftId,
      // Which cart this is. The server re-derives the currency, prices and
      // fees from it — the client never names its own currency.
      ...(market ? { market } : {}),
      status: "new",
      paymentStatus: requiresPayment && proof ? "paid" : "pending",
      paymentMethod: selectedMethod?.name || "",
      date: new Date().toISOString(),
      customer: {
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        ...(brand.checkoutWhatsapp === true && customer.whatsapp?.trim()
          ? { whatsapp: customer.whatsapp.trim() }
          : {}),
        ...(brand.checkoutWhatsapp === true && customer.whatsappName?.trim()
          ? { whatsappName: customer.whatsappName.trim() }
          : {}),
        // Where the order came from, for the owner's order detail. A store with
        // no channel records the site itself rather than leaving this blank.
        contactMethod: channel ? CHANNEL_LABELS[channel.type] : DIRECT_CONTACT_METHOD,
        ...(needleChoice && needleId ? { needle: needleId } : {}),
      },
      shipping: {
        address: customer.address,
        barangay: customer.barangay,
        city: customer.city,
        province: customer.province,
        postal: customer.postal,
        // The Local checkout ships domestically; the International one asks.
        country: market === "international" ? (customer.country ?? "").trim() : "Philippines",
        region: "",
        // The fee this checkout DISPLAYED. The server re-derives the
        // authoritative fee from config by `locationId` (like the admin fee), so
        // a tampered/stale client can't undercharge shipping.
        fee: shippingFee,
        ...(selectedLocation ? { locationId: selectedLocation.id } : {}),
      },
      // Courier the customer chose (its name) — the admin order detail dropdown
      // and tracking both read this. Empty when the store has no shipping set up.
      courier: selectedCourier?.name || "",
      trackingNumber: "",
      // The OWNER's outbound note — theirs to write later from the admin, never
      // seeded from the buyer. The buyer's own words go in customerNote below.
      shippingNote: "",
      // Trimmed here only so a whitespace-only box doesn't render an empty note
      // card on the confirmation screen; the server re-normalizes it regardless.
      customerNote: customerNote.trim(),
      items: lines.map((l): OrderItem => ({
        // The underlying catalog row id (a variation line carries a composite id),
        // so the server matches stock + checkout rules to the real product.
        productId: baseProductId(l.product),
        // Carries the dose (see cartDisplayName) so the order the seller reads
        // names the same thing the checkout showed. Matching is by productId /
        // variation, so a richer label never breaks the server's price + stock
        // lookup (authoritativeItemPrice).
        name: cartDisplayName(l.product),
        qty: l.qty,
        price: unitPrice(l.product, l.qty, groupBuyScope, wholesaleScope),
        ...(l.product.variantName ? { variation: l.product.variantName } : {}),
      })).concat(
        // Bought raffle slots: one line, flagged. The server drops it and adds
        // its own at the configured price (orders.ts stampRaffle).
        raffle && slotCount > 0
          ? [{ name: RAFFLE_SLOT_NAME, qty: slotCount, price: raffle.slotPrice, raffleSlot: true as const }]
          : [],
      ),
      // Echo the fee this checkout DISPLAYED (zero when none was shown). The
      // server never charges this value — it re-stamps the fee from config —
      // but the admin-fee validation rule compares the two and rejects the
      // order when the configured fee changed mid-session, so the customer is
      // never charged a total they didn't see.
      adminFee: { label: adminFee?.label ?? "", amount: adminFee?.amount ?? 0 },
      // What the customer was SHOWN as the processing fee. The server discards
      // it and re-derives its own, using this only to refuse an order that
      // would bill more than the total on screen.
      paymentFee: { label: paymentFee?.label ?? "", amount: paymentFee?.amount ?? 0 },
      // The discount this checkout DISPLAYED. The server re-derives the
      // authoritative amount from config.promoCodes by `code` (like the admin
      // fee / shipping), so a tampered/stale client can't inflate it; it's
      // carried only so the server knows which code the customer applied.
      ...(activePromo && discountAmount > 0
        ? {
            discount: {
              code: activePromo.code,
              label: promoLabel(activePromo.code),
              amount: discountAmount,
            },
          }
        : {}),
      paymentProof: proof || null,
    };

    // Persist FIRST and wait for it. We only tell the customer the order is
    // placed once it's actually stored, so a failed write can never silently
    // drop the order (it previously lived only in this browser's localStorage).
    let result: Awaited<ReturnType<typeof placeStorefrontOrderAction>>;
    try {
      result = await placeStorefrontOrderAction(draft);
    } catch {
      result = { error: "Network error. Please try again." };
    }

    if (!result || "error" in result) {
      placingRef.current = false;
      setPlacing(false);
      // Keep the cart and the drawer open so the customer can retry — nothing
      // was stored, so nothing is lost. draftIdRef is intentionally kept so the
      // retry carries the same idempotency key (a committed-but-unacknowledged
      // write returns the same order instead of duplicating it).
      const reason = result?.error ?? "please try again.";
      // Persistent banner (survives focus changes) AND a toast — the toast alone
      // was being missed because nothing visibly changed in the drawer.
      setPlaceError(`Couldn't place your order: ${reason}`);
      toast(`Couldn't place your order: ${reason}`);
      return;
    }

    // Reconcile the local tracking copy with the authoritative server order
    // (real per-tenant order number + DB id), so same-browser tracking and the
    // chat message reference the exact stored values.
    const order = result.order;
    const orderNum = order.orderNumber || order.id;
    setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    // Also keep a customer-facing copy so this browser can one-tap track it from
    // the Track page without retyping the order number. Drop the (potentially
    // huge, base64) payment proof — it isn't needed for tracking and would eat
    // localStorage quota / persist PII longer than necessary.
    setMyOrders((prev) => [
      { ...order, paymentProof: null },
      ...prev.filter((o) => o.id !== order.id),
    ]);
    // And remember the NUMBER in a cookie, so the Track page can look this order
    // up without the customer transcribing it off the confirmation screen. It
    // matters most to a channel-less store, whose customers are sent to the
    // tracker instead of a chat thread — but it costs nothing to keep for every
    // store, so tracking is one tap everywhere.
    rememberRecentOrder(orderNum);
    // Only now — the order is stored — do the typed details become worth
    // keeping. Unticking the box erases anything saved earlier, too.
    if (rememberDetails) rememberSavedDetails(customer);
    else forgetSavedDetails();

    const message = buildOrderMessage(
      brand,
      lines,
      customer,
      requiresPayment ? { methodName: selectedMethod?.name ?? "", hasProof: !!proof } : undefined,
      orderNum,
      // The fee the server actually charged (snapshotted on the stored order),
      // so the chat total can never drift from the persisted one.
      order.adminFee ?? null,
      // Same for shipping — use the server-stamped courier + fee, not the local
      // selection, so the messaged total matches what was persisted.
      { courier: order.courier, fee: order.shipping?.fee ?? 0 },
      // The server-stamped discount (re-derived from config), so the messaged
      // total reflects what was actually persisted, not the local selection.
      order.discount ?? null,
      // The same wholesale scope the cart priced through, so the seller's copy
      // quotes the wholesale totals the customer actually owes.
      wholesaleScope,
      // The note the SERVER stored, not the local box — same rule as the fee and
      // the discount above: the chat message quotes the persisted order.
      order.customerNote ?? "",
      // The server-stamped QR PH processing fee, so the seller's copy of the
      // total matches the one the customer saw and the one that was persisted.
      order.paymentFee ?? null,
      // The needle label the server stamped (never the local option ID).
      order.customer?.needle ?? null,
    );

    clearCart();
    // Success: release the lock and retire this order's idempotency key so the
    // next checkout starts a fresh logical order.
    draftIdRef.current = null;
    placingRef.current = false;
    setPlacing(false);

    toast(`Order ${orderNum} placed. Review it before you send`);
    onClose();

    // The customer no longer goes straight to the chat app. They land on the
    // Order Confirmed page, check the order over, and fire their chosen channel
    // from there. The pre-built message rides along in sessionStorage so that
    // page doesn't have to re-derive it from a cart we just cleared — and so it
    // survives a reload of the confirmation screen.
    //
    // This also retires the gmail special case: mailto: was unfireable here
    // because the user gesture is spent by the time the awaited save returns.
    // On the confirmation page every channel is a fresh tap, so they all work
    // the same way.
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(
          CONFIRM_HANDOFF_KEY,
          JSON.stringify({ orderId: order.id, message }),
        );
      } catch {
        // Storage full or blocked (private mode). The page still renders the
        // order from myOrders; only the prefilled message is lost.
      }
      window.location.hash = "order-confirmed";
    }
  }

  if (!open) return null;

  return (
    <div className="sf-cart" role="dialog" aria-modal="true" aria-label="Cart">
      <button className="sf-cart__scrim" aria-label="Close cart" onClick={onClose} />
      <aside className="sf-cart__panel">
        <header className="sf-cart__head">
          <h2 className="sf-cart__title">
            {step === "cart"
              ? market === "international"
                ? "International cart"
                : market === "local"
                  ? "Local cart"
                  : "Your cart"
              : step === "payment"
                ? "Payment"
                : brand.checkoutTitle || "Complete your order"}
          </h2>
          <button className="sf-cart__close" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width={22} height={22}>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        {/* Dual-currency stores keep two carts — one per market, each checked out
            on its own in its own currency. Switchable only on the cart step, so
            a half-filled checkout form never silently changes cart. */}
        {market && step === "cart" && (
          <div className="sf-cart__markets" role="tablist" aria-label="Choose a cart">
            {(["local", "international"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={cartMarket === m}
                className={`sf-cart__market${cartMarket === m ? " is-active" : ""}`}
                onClick={() => store.setCartMarket(m)}
              >
                {m === "local" ? `Local · ${store.brand.currency || "₱"}` : "International · USD"}
                <span className="sf-cart__market-count">{store.cartCounts[m]}</span>
              </button>
            ))}
          </div>
        )}

        <div className="sf-cart__body">
          {lines.length === 0 && !slotOnly ? (
            <>
              <p className="sf-cart__empty">Your cart is empty.</p>
              {canBuySlots && raffle && (
                <RaffleCartPanel
                  raffle={raffle}
                  currency={currency}
                  productSubtotal={0}
                  slots={slotCount}
                  canBuySlots
                  onSlots={store.setRaffleSlots}
                  rulesAccepted={raffleRulesOk}
                  onRulesAccepted={setRaffleRulesOk}
                />
              )}
            </>
          ) : step === "cart" ? (
            <>
            {rules.cartWarning && <p className="sf-cart__notice">{rules.cartWarning}</p>}
            {pricesUpdated && (
              <p className="sf-cart__notice" role="status">
                Prices updated since you added these. Your total reflects the
                latest store prices.
              </p>
            )}
            <PromoMeter
              currency={currency}
              rungs={voucherRungs}
              freeShipping={freeShipNudge}
            />
            {raffle && (
              <RaffleCartPanel
                raffle={raffle}
                currency={currency}
                productSubtotal={subtotal}
                slots={slotCount}
                canBuySlots={canBuySlots}
                onSlots={store.setRaffleSlots}
                rulesAccepted={raffleRulesOk}
                onRulesAccepted={setRaffleRulesOk}
              />
            )}
            <ul className="sf-cart__lines">
              {lines.map((l) => {
                const cur = l.product.currency || currency;
                const reseller = isResellerQty(l.product, l.qty, wholesaleScope);
                const up = unitPrice(l.product, l.qty, groupBuyScope, wholesaleScope);
                // How many more units unlock the wholesale price — counted across
                // every option of this product, the same way the price is.
                const toReseller = reseller
                  ? 0
                  : wholesaleRemaining(l.product, l.qty, wholesaleScope);
                // The dose lives in the variations, so a product added without
                // picking one (the group-buy page has no picker) is named here.
                const shownName = cartDisplayName(l.product);
                return (
                <li key={l.product.id} className="sf-cart__line">
                  <div className="sf-cart__line-info">
                    <span className="sf-cart__line-name">{shownName}</span>
                    <span className="sf-cart__line-price">
                      {reseller && (
                        <span className="sf-cart__line-retail">
                          <span className="sf-sr-only">Retail price </span>
                          <s>
                            {cur}
                            {l.product.price.toLocaleString()}
                          </s>
                        </span>
                      )}
                      <span>
                        {reseller && <span className="sf-sr-only">reseller price </span>}
                        {cur}
                        {up.toLocaleString()}
                      </span>
                      {reseller && (
                        <span className="sf-cart__line-reseller">
                          Reseller · {resellerTierLabel(l.product)}
                        </span>
                      )}
                    </span>
                    {toReseller > 0 && (
                      <span className="sf-cart__line-nudge">
                        Add {toReseller} more for the reseller price
                      </span>
                    )}
                  </div>
                  {/* Typable, and it SETS the line rather than adding to it —
                      typing 5 into a line of 2 adds 3. Capped at everything the
                      store can supply for this line (what is already in the
                      cart plus the room left), so the box can't hold a quantity
                      checkout would reject; Infinity for a group-buy pre-order.
                      min 0 keeps the old behaviour where "−" on the last unit
                      clears the line. */}
                  <QtyField
                    value={l.qty}
                    onChange={(next) => setLineQty(l.product, next)}
                    min={0}
                    max={l.qty + cartLineRoom(l, groupBuyScope)}
                    itemName={shownName}
                    className="sf-cart__qty"
                    commit="blur"
                  />
                  <button className="sf-cart__remove" aria-label={`Remove ${shownName}`} onClick={() => removeLine(l.product.id)}>
                    Remove
                  </button>
                </li>
                );
              })}
            </ul>
            </>
          ) : step === "details" ? (
            <form className="sf-cart__form" onSubmit={(e) => e.preventDefault()}>
              {brand.checkoutNote && <p className="sf-cart__note">{brand.checkoutNote}</p>}
              {rules.checkoutNotice && <p className="sf-cart__note">{rules.checkoutNotice}</p>}
              {brand.customerAccountsEnabled && (
                <p className="sf-cart__account">
                  {account ? (
                    <>Signed in as <strong>{account.email}</strong>. This order will be saved to your account.</>
                  ) : (
                    <>
                      Have an account?{" "}
                      <a href="#account" onClick={onClose}>
                        Sign in
                      </a>{" "}
                      to keep this order in your order history, or continue as a guest.
                    </>
                  )}
                </p>
              )}
              {showDetailsCard ? (
                <section className="sf-cart__saved" aria-label="Your details">
                  {feeWaived && configuredFee && (
                    <p className="sf-cart__saved-welcome" role="status">
                      Welcome back! This adds to your group-buy order. Your {configuredFee.label.toLowerCase()} is
                      already paid.
                    </p>
                  )}
                  <div className="sf-cart__saved-head">
                    <span className="sf-cart__saved-eyebrow">{account ? "Ordering as · from your account" : "Ordering as"}</span>
                    <button type="button" className="sf-cart__saved-edit" onClick={() => setEditingDetails(true)}>
                      Edit
                    </button>
                  </div>
                  <p className="sf-cart__saved-name">{customer.name}</p>
                  <p className="sf-cart__saved-line">
                    {[customer.phone, customer.email].map((v) => v.trim()).filter(Boolean).join(" · ")}
                  </p>
                  {savedAddress && <p className="sf-cart__saved-line">{savedAddress}</p>}
                  <button type="button" className="sf-cart__remember-forget" onClick={forgetDetails}>
                    Not you? Clear saved details
                  </button>
                </section>
              ) : (
              <>
              <div className="sf-cart__fields">
                {visibleFields.map((f) => (
                  <label key={f.key} className="sf-cart__field">
                    <span>
                      {f.label}
                      {f.required && <em aria-hidden> *</em>}
                    </span>
                    <input
                      type={f.type || "text"}
                      value={customer[f.key] ?? ""}
                      required={f.required}
                      aria-invalid={touched && f.required && !(customer[f.key] ?? "").trim() ? true : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
              <div className="sf-cart__remember">
                <label className="sf-cart__remember-check">
                  <input
                    type="checkbox"
                    checked={rememberDetails}
                    onChange={(e) => setRememberDetails(e.target.checked)}
                  />
                  <span>Remember my details on this device for next time</span>
                </label>
                {hasSavedDetails && (
                  <button type="button" className="sf-cart__remember-forget" onClick={forgetDetails}>
                    Not you? Clear saved details
                  </button>
                )}
              </div>
              </>
              )}

              {shippingEnabled && (
                <div className="sf-cart__ship">
                  <label className="sf-cart__field">
                    <span>
                      Courier<em aria-hidden> *</em>
                    </span>
                    <select
                      className="sf-cart__select"
                      value={courierId}
                      aria-invalid={touched && !selectedCourier ? true : undefined}
                      onChange={(e) => {
                        // Switching couriers invalidates the prior location pick.
                        setCourierId(e.target.value);
                        setLocationId("");
                      }}
                    >
                      <option value="" disabled>
                        Select a courier…
                      </option>
                      {shipCouriers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {courierNote(selectedCourier) && (
                    <p className="sf-cart__courier-note">{courierNote(selectedCourier)}</p>
                  )}
                  {codCourier ? (
                    // COD/no-location courier (Lalamove, Maxim…) — no location to
                    // pick and no shipping fee; the customer pays on delivery.
                    <div className="sf-cart__field sf-cart__ship-cod">
                      <span>Shipping</span>
                      <p className="sf-cart__ship-cod-note">
                        Cash on delivery: no shipping fee collected here.
                      </p>
                    </div>
                  ) : (
                    <label className="sf-cart__field">
                      <span>
                        Shipping location<em aria-hidden> *</em>
                      </span>
                      <select
                        className="sf-cart__select"
                        value={locationId}
                        disabled={!selectedCourier}
                        aria-invalid={
                          touched && !!selectedCourier && !selectedLocation ? true : undefined
                        }
                        onChange={(e) => setLocationId(e.target.value)}
                      >
                        <option value="" disabled>
                          {selectedCourier ? "Select a location…" : "Choose a courier first"}
                        </option>
                        {courierLocations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {/* No per-location fee → just the location name; don't
                                label it "Free" (the store may charge shipping another
                                way, e.g. a flat/admin fee). */}
                            {l.price
                              ? `${l.name} · ${currency}${l.price.toLocaleString()}`
                              : l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {needleChoice && (
                <NeedleChoicePicker
                  config={needleChoice}
                  value={needleId}
                  onChange={setNeedleId}
                  invalid={touched && !needleValid}
                />
              )}

              {/* The buyer's note. Sits after the address and courier — it is
                  usually ABOUT the delivery — and before payment, so nothing
                  about it interrupts the money step. Optional, always. */}
              {rules.customerNoteEnabled && (
                <label className="sf-cart__field sf-cart__note-field">
                  <span>
                    {customerNoteLabel(rules)}{" "}
                    <em className="sf-cart__note-opt">(optional)</em>
                  </span>
                  <textarea
                    className="sf-cart__note-input"
                    rows={3}
                    maxLength={CUSTOMER_NOTE_MAX}
                    placeholder="Anything we should know? e.g. deliver after 5pm, gate code, preferred packaging"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                  />
                  <span className="sf-cart__note-count" aria-hidden>
                    {customerNote.length}/{CUSTOMER_NOTE_MAX}
                  </span>
                </label>
              )}

              <div className="sf-cart__promo">
                <span className="sf-cart__promo-label">Discount code</span>
                {!appliedPromo && autoPromo && (
                  <p className="sf-cart__promo-auto" role="status">
                    <strong>{autoPromo.code}</strong> applied automatically. You save{" "}
                    {currency}
                    {discountAmount.toLocaleString()}. Have another code? Enter it below.
                  </p>
                )}
                {appliedPromo ? (
                  <div className="sf-cart__promo-applied">
                    <span className="sf-cart__promo-chip">
                      {rewardKind === "credit"
                        ? `Store credit: ${currency}${discountAmount.toLocaleString()} off`
                        : `${appliedPromo.code}${rewardKind === "referral" ? " (referral)" : ""}: ${
                            appliedPromo.type === "percent"
                              ? `${appliedPromo.value}% off`
                              : `${currency}${Math.min(appliedPromo.value, subtotal).toLocaleString()} off`
                          }`}
                    </span>
                    <button
                      type="button"
                      className="sf-cart__promo-remove"
                      onClick={removePromo}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <>
                  {myRewards && (myRewards.creditBalance > 0 || myRewards.vouchers.length > 0) && (
                    <div className="sf-cart__rewards" aria-label="Your rewards">
                      {myRewards.creditBalance > 0 && (
                        <button
                          type="button"
                          className="sf-cart__reward"
                          disabled={checkingCode}
                          onClick={() => void applyPromo(STORE_CREDIT_CODE)}
                        >
                          Use {currency}
                          {myRewards.creditBalance.toLocaleString()} store credit
                        </button>
                      )}
                      {myRewards.vouchers.map((v) => (
                        <button
                          key={v.code}
                          type="button"
                          className="sf-cart__reward"
                          disabled={checkingCode}
                          onClick={() => void applyPromo(v.code)}
                        >
                          {currency}
                          {v.amount.toLocaleString()} voucher · {v.code}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="sf-cart__promo-row">
                    <input
                      type="text"
                      className="sf-cart__promo-input"
                      value={discountInput}
                      placeholder="Enter code"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={promoError ? true : undefined}
                      onChange={(e) => {
                        setDiscountInput(e.target.value.toUpperCase());
                        if (promoError) setPromoError("");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (!checkingCode) void applyPromo();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="sf-cart__promo-apply"
                      disabled={!discountInput.trim() || checkingCode}
                      onClick={() => void applyPromo()}
                    >
                      {checkingCode ? "Checking…" : "Apply"}
                    </button>
                  </div>
                  </>
                )}
                {promoError && (
                  <p className="sf-cart__promo-error" role="alert">
                    {promoError}
                  </p>
                )}
              </div>
            </form>
          ) : (
            <div className="sf-cart__pay">
              <p className="sf-cart__note">
                Choose a payment method, send your payment, then upload a screenshot of your
                proof of payment. We&apos;ll confirm your order once we receive it.
              </p>

              <div className="sf-cart__pay-methods" role="radiogroup" aria-label="Payment method">
                {payMethods.map((m) => {
                  const active = m.id === methodId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`sf-cart__pay-method ${active ? "is-active" : ""}`}
                      onClick={() => setMethodId(m.id)}
                    >
                      <span className="sf-cart__pay-method-dot" aria-hidden />
                      <span className="sf-cart__pay-method-name">{m.name}</span>
                    </button>
                  );
                })}
              </div>

              {selectedMethod && (
                <div className="sf-cart__pay-detail">
                  <div className="sf-cart__pay-detail-rows">
                    <div>
                      <span className="sf-cart__pay-detail-label">Account name</span>
                      <span className="sf-cart__pay-detail-val">{selectedMethod.account || "—"}</span>
                    </div>
                    <div>
                      <span className="sf-cart__pay-detail-label">Account / number</span>
                      <span className="sf-cart__pay-detail-val">{selectedMethod.number || "—"}</span>
                    </div>
                  </div>
                  {selectedMethod.qrImage && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className="sf-cart__pay-qr"
                      src={imageUrl(selectedMethod.qrImage, { width: 480 })}
                      alt={`${selectedMethod.name} QR code`}
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                </div>
              )}

              <div className="sf-cart__proof">
                <span className="sf-cart__proof-label">
                  Proof of payment
                  {requiresProof ? (
                    <em aria-hidden> *</em>
                  ) : (
                    <span className="sf-cart__proof-optional"> (optional)</span>
                  )}
                </span>
                <div
                  className={`sf-cart__proof-drop ${drag ? "is-dragover" : ""} ${
                    requiresProof && paymentTouched && !proof ? "is-invalid" : ""
                  }`}
                  onClick={() => proofRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    void handleProof(e.dataTransfer.files?.[0]);
                  }}
                >
                  {uploadingProof ? (
                    <>
                      <span className="sf-cart__proof-title">Uploading…</span>
                      <span className="sf-cart__proof-sub">Sending your screenshot</span>
                    </>
                  ) : proof ? (
                    <div className="sf-cart__proof-preview">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={proof} alt="Proof of payment" />
                      <span className="sf-cart__proof-name">{proofName}</span>
                    </div>
                  ) : (
                    <>
                      <span className="sf-cart__proof-title">Click to upload proof of payment</span>
                      <span className="sf-cart__proof-sub">or drag and drop a screenshot</span>
                    </>
                  )}
                  {/* Extensions alongside the wildcard: some Android pickers match on
                      extension and grey out a real .heic/.jpg when only "image/*"
                      is offered — the file can't even be selected. */}
                  <input
                    ref={proofRef}
                    type="file"
                    accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.heic,.heif,.avif"
                    style={{ display: "none" }}
                    onChange={(e) => { void handleProof(e.target.files?.[0]); }}
                  />
                </div>
                {proof && (
                  <button
                    type="button"
                    className="sf-cart__proof-clear"
                    onClick={() => { setProof(""); setProofName(""); }}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {(lines.length > 0 || slotOnly) && (
          <footer className="sf-cart__foot">
            {/* The courier's own booking form (a Lalamove link, say). Shown only
                while that courier is selected, and only once the customer has
                reached the steps where a courier exists — informational, never a
                gate: the store cannot verify an off-site form was completed, so
                blocking Place Order on it would strand honest buyers. */}
            {courierBooking && step !== "cart" && (
              <div className="sf-cart__booking">
                <div className="sf-cart__booking-head">
                  {courierBooking.name} delivery
                </div>
                <p className="sf-cart__booking-note">
                  Complete the delivery form before submitting your order.
                </p>
                <a
                  className="sf-cart__booking-link"
                  href={courierBooking.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open {courierBooking.name} form
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                </a>
              </div>
            )}
            {payLater && (
              <p className="sf-cart__notice" role="status">
                {PAY_LATER_CHECKOUT_NOTE} Once the round closes, you&apos;ll get your total and the
                ways to pay.
              </p>
            )}
            <div className="sf-cart__totals">
              {(adminFee ||
                slotsTotal > 0 ||
                feeWaived ||
                paymentFee ||
                shippingFee > 0 ||
                shippingWaived ||
                discountAmount > 0) && (
                <>
                  {!slotOnly && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>Subtotal</span>
                      <span>
                        {currency}
                        {subtotal.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {slotsTotal > 0 && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>Raffle slots × {slotCount}</span>
                      <span>
                        {currency}
                        {slotsTotal.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {discountAmount > 0 && (
                    <div className="sf-cart__total sf-cart__total--sub sf-cart__total--discount">
                      <span>Discount{activePromo ? ` · ${activePromo.code}` : ""}</span>
                      <span>
                        −{currency}
                        {discountAmount.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {(shippingFee > 0 || shippingWaived) && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>
                        Shipping
                        {flatShipping !== undefined
                          ? " · once per group buy"
                          : selectedLocation
                            ? ` · ${selectedLocation.name}`
                            : ""}
                      </span>
                      <span>
                        {shippingWaived ? (
                          "Free"
                        ) : (
                          <>
                            {currency}
                            {shippingFee.toLocaleString()}
                          </>
                        )}
                      </span>
                    </div>
                  )}
                  {feeWaived && configuredFee && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>{configuredFee.label} · paid on your first order</span>
                      <span>
                        {currency}0
                      </span>
                    </div>
                  )}
                  {adminFee && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>{adminFee.label}</span>
                      {feeChecking ? (
                        <span className="sf-cart__checking" role="status">
                          Checking…
                        </span>
                      ) : (
                        <span>
                          {currency}
                          {adminFee.amount.toLocaleString()}
                        </span>
                      )}
                    </div>
                  )}
                  {paymentFee && (
                    <div className="sf-cart__total sf-cart__total--sub">
                      <span>{paymentFee.label}</span>
                      <span>
                        {currency}
                        {paymentFee.amount.toLocaleString()}
                      </span>
                    </div>
                  )}
                </>
              )}
              <div className="sf-cart__total">
                <span>{payLater ? "Due after close" : "Total"}</span>
                <strong>
                  {currency}
                  {total.toLocaleString()}
                </strong>
              </div>
            </div>

            {step === "cart" ? (
              <>
                {storeClosed && (
                  <div className="sf-cart__rules">
                    <p className="sf-cart__error" role="alert">
                      {STORE_CLOSED_BLOCK_MESSAGE}
                    </p>
                  </div>
                )}
                {violations.length > 0 && (
                  <div className="sf-cart__rules">
                    {violations.map((v) => (
                      <p
                        // A cart can hold several sold-out lines, so `rule`
                        // alone is not unique — qualify it with the product.
                        key={"productId" in v ? `${v.rule}:${v.productId}` : v.rule}
                        className={v.blocking ? "sf-cart__error" : "sf-cart__warn"}
                        role={v.blocking ? "alert" : "status"}
                      >
                        {v.message}
                      </p>
                    ))}
                  </div>
                )}
                <CheckoutNudge text={buttons.cartNudge} />
                {raffleRulesMissing && !storeClosed && (
                  <p className="sf-raffle-cart__hint" role="status">
                    Tick the raffle rules above to continue.
                  </p>
                )}
                <button
                  className="btn btn-primary sf-cart__cta"
                  disabled={blocked}
                  onClick={() => setStep("details")}
                >
                  {checkoutButtonLabel(buttons, "cart")}
                </button>
              </>
            ) : step === "details" && requiresPayment ? (
              <>
                {touched && !detailsValid && (
                  <p className="sf-cart__error">Please fill in the required fields.</p>
                )}
                {touched && detailsValid && !shippingValid && (
                  <p className="sf-cart__error">{shippingError}</p>
                )}
                <CheckoutNudge text={buttons.detailsNudge} />
                <button
                  className="btn btn-primary sf-cart__cta"
                  onClick={() => {
                    setTouched(true);
                    if (detailsValid && shippingValid) setStep("payment");
                  }}
                >
                  {checkoutButtonLabel(buttons, "payment")}
                </button>
                <button className="sf-cart__back" onClick={() => setStep("cart")}>
                  ← Back to cart
                </button>
              </>
            ) : (
              <>
                {step === "details" && touched && !detailsValid && (
                  <p className="sf-cart__error">Please fill in the required fields.</p>
                )}
                {step === "details" && touched && detailsValid && !shippingValid && (
                  <p className="sf-cart__error">{shippingError}</p>
                )}
                {step === "payment" && paymentTouched && !paymentValid && (
                  <p className="sf-cart__error">
                    {!selectedMethod
                      ? "Please choose a payment method."
                      : "Please upload your proof of payment."}
                  </p>
                )}
                {placeError && (
                  <p className="sf-cart__error" role="alert">
                    {placeError}
                  </p>
                )}
                <CheckoutNudge text={step === "payment" ? buttons.paymentNudge : buttons.detailsNudge} />
                {directHandoff ? (
                  // No chat channel to send it to, so the site itself takes the
                  // order. Same validation gates as the channel buttons below —
                  // only the destination differs.
                  <button
                    className="btn btn-primary sf-cart__cta sf-cart__place"
                    disabled={placing || feeChecking}
                    aria-busy={placing || feeChecking}
                    onClick={() => {
                      if (step === "details") setTouched(true);
                      if (step === "payment") setPaymentTouched(true);
                      if (detailsValid && shippingValid && paymentValid) void placeOrder(null);
                    }}
                  >
                    {placing ? "Placing order…" : feeChecking ? "Checking your total…" : checkoutButtonLabel(buttons, "place")}
                  </button>
                ) : (
                  <>
                    <p className="sf-cart__channels-label">{checkoutButtonLabel(buttons, "channelsHeading")}</p>
                    <div className="sf-cart__channels">
                      {channels.map((c) => (
                        <button
                          key={c.type}
                          className="btn btn-primary sf-cart__channel"
                          disabled={placing || feeChecking}
                          aria-busy={placing || feeChecking}
                          onClick={() => {
                            if (step === "details") setTouched(true);
                            if (step === "payment") setPaymentTouched(true);
                            if (detailsValid && shippingValid && paymentValid) void placeOrder(c);
                          }}
                        >
                          {placing
                            ? "Placing order…"
                            : channelButtonLabel(buttons, CHANNEL_LABELS[c.type], channels.length)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <button
                  className="sf-cart__back"
                  onClick={() => setStep(step === "payment" ? "details" : "cart")}
                >
                  {step === "payment" ? "← Back to details" : "← Back to cart"}
                </button>
              </>
            )}
          </footer>
        )}
      </aside>
    </div>
  );
}

/** The owner's optional persuasion line above a checkout step's button
 *  (branding.config.checkoutButtons.*Nudge). Renders nothing when blank. */
function CheckoutNudge({ text }: { text: string }) {
  if (!text) return null;
  return <p className="sf-cart__nudge">{text}</p>;
}
