import type { IntlLocalConfig } from "@/lib/storefront/intl-local/config";
import type { Market, ProductMarket } from "@/lib/storefront/markets";
import type { GbPaymentMode } from "@/lib/storefront/gb-payment-mode";
import type { BrandSplash } from "@/lib/storefront/brand-splash";

// Domain types for the white-label storefront + its admin.
// Ported from the Claude Design handoff bundle (window.PRODUCTS, CATEGORIES, …).

import type { HeroTextField, HeroFieldStyle } from "@/lib/theme/tokens";
import type { CheckoutRulesConfig } from "@/lib/storefront/checkout-rules";
import type { StorefrontBanner } from "@/lib/storefront/banner";
import type { HeroMedia } from "@/lib/storefront/hero-media";
import type { GroupBuyRules } from "@/lib/storefront/group-buy-rules";
import type { TwoWaysMode } from "@/lib/storefront/two-ways-mode";
import type { StoreStatus } from "@/lib/storefront/store-status";
import type { ProductClass } from "@/lib/storefront/product-class";
import type { SortCategory } from "@/lib/storefront/sort-categories";
import type { ArticleSummary } from "@/lib/storefront/articles";
import type { ReconVideo, ReconVideosPage } from "@/lib/storefront/recon-videos";
import type { NeedleChoiceConfig } from "@/lib/storefront/needle-choice";
import type { AssessmentConfig } from "@/lib/storefront/assessment";
import type { NoticeModalConfig } from "@/lib/storefront/notice-modal";
import type { StoredPopup } from "@/lib/storefront/announcement-popup";
import type { TrackNoteConfig } from "@/lib/storefront/track-note";
import type { TimelineConfig } from "@/lib/storefront/timeline";
import type { CampaignWindow, SaleCampaignConfig } from "@/lib/storefront/sale-campaign";
import type { FreeShippingThreshold } from "@/lib/storefront/free-shipping";
import type { BrandTrial } from "@/lib/trial/trial-state";
import type { BrandSubscription } from "@/lib/subscription/subscription-state";
import type { FeatureSpotlight } from "@/lib/features/feature-spotlight";
import type {
  GroupBuyCapabilities,
  GroupBuySettings,
  GroupBuyStorefrontGate,
} from "@/lib/storefront/group-buy";
import type { GroupBuyBanner } from "@/lib/storefront/group-buy-banner";
import type { GroupBuyTeaser } from "@/lib/storefront/gb-access";
import type { GroupBuyContent } from "@/lib/storefront/gb-content";
import type { GroupBuyLiveBannerConfig } from "@/lib/storefront/gb-live-banner";
import type { HeroCountdown, HeroCountdownConfig } from "@/lib/storefront/hero-countdown";
import type { CardDesign, CardTemplate } from "./cardDesign";
import type { HomeLayout } from "@/lib/storefront/home-layout";
import type { BoutiqueConfig } from "@/lib/storefront/boutique-home";
import type { EditorialConfig } from "@/lib/storefront/editorial-home";

export type Product = {
  id: string;
  /** URL-safe, unique-per-tenant key this product is SHARED by: /p/<slug> and
   *  #p/<slug>. Optional because the DB column is nullable and is only filled on
   *  the create path — imported and seeded rows have none and fall back to `id`.
   *  Never read directly; go through lib/storefront/product-link.ts. */
  slug?: string | null;
  name: string;
  description: string;
  price: number;
  currency: string;
  purity?: string;
  category: string;
  /** The admin-managed SORT category this product belongs to (a `group` entry in
   *  branding.config.sortCategories). Distinct from `category`, which is the
   *  storefront's filter chip. Absent = unassigned: the product still shows,
   *  just after every assigned block. Stored in `metadata.sortCategory`. */
  sortCategory?: string;
  /** Pins the product to the very top of the catalog (and badges it). */
  featured: boolean;
  /** Slot in the owner's arrangement (branding.config.productOrder), stamped
   *  at load by applyProductOrder. Absent = not arranged. Never persisted on
   *  the row. */
  position?: number;
  /** ISO timestamp of the catalog row, so the "New Arrivals" sort has real data
   *  to rank by. Absent on demo/seed products → those sort last. */
  createdAt?: string;
  /** The MAIN photo — what the card, cart and share preview show. */
  image: string | null;
  /** Further photos after the main one (angles, label, box). Absent/empty = a
   *  single-photo product. Persisted as `images[1..]`; see product-photos.ts. */
  extraImages?: string[];
  stock?: number;
  available?: boolean;
  discountPrice?: number | null;
  discountEnabled?: boolean;
  isSet?: boolean;
  inclusions?: { name: string; qty: number }[];
  molecularWeight?: string;
  cas?: string;
  storage?: string;
  sequence?: string;
  sizes?: string;
  /** Per-product variations (e.g. dosage/size options like "5mg", "10mg"), each
   *  with its own price in the storefront's major units. Empty/absent = the
   *  product is sold as a single option at the base `price`. Stored in
   *  `metadata.variations`; the admin Products screen edits these.
   *
   *  `stock` is optional per variation: a number tracks that option's own
   *  inventory; absent falls back to the base product `stock`. See
   *  effectiveStock in lib/storefront/inventory.ts.
   *
   *  `gbPrice` is optional per variation and works the same opt-in way: it is
   *  what THIS option costs inside a live group-buy round. It exists because the
   *  product-level `gbPrice` is a single number, so a multi-size listing had no
   *  way to price each size in a round — every option was charged the base
   *  option's group price. Absent means "no group price for this option", and
   *  the option sells at its own `price`; it deliberately does NOT fall back to
   *  the product's `gbPrice`, which would undercharge every larger size. See
   *  makeVariationEntry in storefront/checkout.ts.
   *
   *  `image` is optional per variation too: the option's own hosted photo. It
   *  exists because variations are not always doses — a seller may list 81
   *  colorways, where a bare name says nothing about the product. The card turns
   *  these into a swipeable gallery (see lib/storefront/product-gallery.ts); a
   *  product whose options carry none renders exactly as it always has.
   *  `extraImages` are that option's further photos after `image`; every one of
   *  them selects the option when swiped to.
   *
   *  `includes` is the option's own packing list, one item per line ("10 pcs
   *  syringes"). The card and detail modal show it only while that option is
   *  picked, so a "Vial only" buyer is never told the set's extras come with it
   *  (see selectedIncludes in lib/storefront/variations.ts). */
  variations?: {
    name: string;
    price: number;
    stock?: number;
    gbPrice?: number;
    /** This option's own sale price (opt-in). Real only when positive and below
     *  `price` — see activeVariationSale in lib/storefront/sale.ts. */
    salePrice?: number;
    image?: string;
    extraImages?: string[];
    includes?: string;
    /** Vials per supplier kit for THIS option (Bunuan/Ligwak kits are per
     *  variation). Absent = the product's vialsPerKit. See lib/storefront/gb-kits. */
    kitSize?: number;
    /** This option's International (USD) price. Absent = the option isn't sold
     *  internationally. See lib/storefront/markets.ts. */
    usdPrice?: number;
    /** `false` = this option is off sale (hidden from customers, refused at
     *  checkout) while the product's other options keep selling. Absent =
     *  listed. See lib/storefront/variation-availability. */
    available?: boolean;
    /** Render/placement-only: the LIVE round leaves this option out
     *  (GroupBuy.excludedVariations). Never persisted. */
    notInRound?: boolean;
  }[];
  /** Set on a CART ENTRY that represents a chosen variation (a catalog product
   *  is cloned with the variation's price + a composite `id`). `variantOf` is the
   *  underlying catalog product id — used so the shared product stock is counted
   *  correctly and the order's stock deduction matches the real row. `variantName`
   *  is the chosen option label. Both absent on catalog products. */
  variantOf?: string;
  variantName?: string;
  /** Wholesale / reseller pricing tier. Both price legs optional — "vials only" =
   *  peptide + bac water; "complete set" = with syringes/swabs. `minQty` is the
   *  per-product minimum order that unlocks the wholesale price; unset falls back
   *  to the global RESELLER_MIN_QTY default. */
  reseller?: { vialsOnly?: number; completeSet?: number; minQty?: number };
  /** Wholesale (MOQ) pricing, set per PARENT product in Product Management and
   *  stored in `metadata.wholesale`. `moq` is the minimum COMBINED quantity of
   *  this product — every variation counts toward the same number — and `price`
   *  is the unit price the whole quantity pays once it is reached. Present on a
   *  variation cart entry too: makeVariationEntry copies the parent's config, so
   *  the options of one product share one MOQ and one wholesale price. Absent or
   *  `enabled: false` = the product sells at retail at every quantity. Read
   *  through resolveWholesale in lib/storefront/wholesale.ts, never directly. */
  wholesale?: { enabled: boolean; moq: number; price: number };
  /** Order Ratio Control classification the storefront admin set on this product
   *  (peptide / bacWater / other). Absent → the ratio engine falls back to the
   *  name/category/sequence heuristic. Stored in `metadata.productClass`. */
  productClass?: ProductClass;
  /** "gb" = group-buy listing (sold under a buying window, priced by gbPrice);
   *  "onhand" / absent = regular stocked item. */
  productType?: "gb" | "onhand";
  /** Group-buy price for productType "gb"; 0/absent = uses the regular price. */
  gbPrice?: number;
  /** False keeps the product visible in the catalog but blocks add-to-cart. */
  purchasable?: boolean;
  /** "Price on request": the item is on hand but has no fixed price. The catalog
   *  shows an "On hand — message for price" label instead of a price and blocks
   *  add-to-cart (the customer messages the store to order). */
  priceOnRequest?: boolean;
  /** When true, any checkout containing this product waives the configured
   *  shipping-location fee. Stored in Product.metadata.freeShipping. */
  freeShipping?: boolean;
  /** The product's sale price (discountPrice, and each variation's salePrice)
   *  runs only while the Sale Campaign is live. Stored in
   *  Product.metadata.saleCampaignOnly. */
  saleCampaignOnly?: boolean;
  /** TRANSIENT, server-stamped (stampCampaignWindow) — never persisted. The
   *  campaign window a campaign-only sale checks against the clock. */
  campaignWindow?: CampaignWindow;
  /** "Made to order": the item is manufactured AFTER the order is placed, so it
   *  has no inventory and is never stock-gated — no "Sold out" badge, no cart
   *  cap, no deduction on confirm. The same statement isGroupBuyPreorder makes
   *  about a live round, but permanent and per-product. Stored in
   *  `metadata.madeToOrder`; gated on FEATURES.STORE_MADE_TO_ORDER and stripped
   *  fail-closed when the tenant isn't entitled. See lib/storefront/made-to-order. */
  madeToOrder?: boolean;
  /** Vials the supplier packs in one kit of this product (group-buy-only
   *  stores). Drives the group buy's kit progress and the supplier report's
   *  kits-to-order. Absent = not set. See lib/storefront/gb-moq-kits. */
  vialsPerKit?: number;
  /** Dual-currency stores (Intl & Local layout): where the product is sold —
   *  "local" (absent, every existing product), "international" or "both".
   *  Stored in `metadata.market`. See lib/storefront/markets.ts. */
  market?: ProductMarket;
  /** International (USD) list price; absent = not priced in USD. */
  usdPrice?: number;
  /** International sale price, used while `discountEnabled`. */
  usdDiscountPrice?: number;
  /** Set on a MARKET VIEW of the product (the shop page it is listed on and
   *  the cart it lands in) — never persisted. Absent = local. */
  sellMarket?: Market;
};

/** `image` is the owner's uploaded picture for the category's storefront tile /
 *  badge — optional; absent = the first product photo in it (buildCategoryTiles).
 *  Only ever a URL that passed categoryImage(). */
export type Category = { id: string; label: string; image?: string };

/** `productId` links the line back to the catalog so confirming the order can
 *  deduct stock; absent on legacy orders, which fall back to a name match. */
export type OrderItem = {
  name: string;
  qty: number;
  price: number;
  productId?: string;
  /** The chosen variation/option label (e.g. "10mg") when the line was a product
   *  variation. The `name` already carries it for display; this keeps it as a
   *  structured field for reports. Absent on single-option lines. */
  variation?: string;
  /** Server stamps on a STORED line (Bunuan/Ligwak — never read from a checkout
   *  payload; see dbOrderToStorefront). `cancelledQty` = vials ligwak'd off this
   *  line; `placedAt` = when the store added these vials; `addedBy` marks a line
   *  the store added; `changedByStore` + `originalQty` mark a line the store
   *  lowered. All absent on an ordinary line. */
  cancelledQty?: number;
  placedAt?: string;
  addedBy?: "store";
  changedByStore?: true;
  originalQty?: number;
  /** A bought raffle slot (lib/storefront/raffle): no catalog product, priced
   *  by the server from the raffle config. Every stock/report reader skips it. */
  raffleSlot?: true;
};

/** The Ligwak re-total of a group-buy order, major units (lib/orders/gb-totals). */
export type OrderGbTotals = {
  subtotal: number;
  successSubtotal: number;
  discount: number;
  shipping: number;
  adminFee: number;
  paymentFee: number;
  originalTotal: number;
  newTotal: number;
  amountDue: number;
  refundDue: number;
};

export type OrderRefundStatus = "for_review" | "refund_pending" | "refunded";

export type OrderStatus =
  | "new"
  | "confirmed"
  | "processing"
  | "ready"
  | "shipped"
  | "delivered"
  | "cancelled";

/** Retail (the default for every order ever placed before the reseller portal)
 *  or a wholesale order placed through the gated reseller catalog. */
export type OrderType = "retail" | "reseller";

/** One entry in an order's fulfillment journey — a status and when it was set. */
export type OrderStatusEvent = { status: OrderStatus; at: string };

export type Order = {
  id: string;
  /** Tenant-facing formatted code, e.g. ABC-1001. Assigned at checkout hand-off. */
  orderNumber?: string;
  /** Dual-currency stores: the cart this order came from. Sent by the checkout;
   *  the server re-derives prices, fees and currency from it. */
  market?: Market;
  /** The currency the order was charged in ("USD", "PHP"…), stamped server-side.
   *  Absent / "" = the store's own currency (every order before dual markets). */
  currency?: string;
  status: OrderStatus;
  paymentStatus: "pending" | "paid";
  paymentMethod: string;
  date: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    /** Only on stores that ask for it (Brand.checkoutWhatsapp). */
    whatsapp?: string;
    /** The buyer's WhatsApp display name — asked together with `whatsapp`. */
    whatsappName?: string;
    contactMethod: string;
    /** Needle size the buyer picked at checkout (FEATURES.STORE_NEEDLE_CHOICE).
     *  At checkout the client sends the option ID here; the server swaps it for
     *  the owner's label (resolveNeedleForOrder) before storing. */
    needle?: string;
    /** Where the buyer actually reached the store — set by the ADMIN on the
     *  order screen (website + app), never at checkout. Canonical handle:
     *  "+639171234567" or "@username". See lib/orders/buyer-contact.ts. */
    reachedVia?: { app: "whatsapp" | "telegram"; handle: string };
  };
  shipping: {
    address: string;
    barangay: string;
    city: string;
    province: string;
    postal: string;
    country: string;
    region: string;
    fee: number;
    /** The ShippingLocation the customer picked at checkout (ShippingLocation.id).
     *  Sent so the server can re-derive the authoritative fee from config — the
     *  client's `fee` is only what was displayed. Absent on legacy/demo orders
     *  and when the store has no shipping locations configured. */
    locationId?: string;
  };
  courier: string;
  trackingNumber: string;
  shippingNote: string;
  /** The BUYER's note from checkout — a special request, a delivery window, a
   *  gate code. Read-only to the owner: `shippingNote` above is their channel,
   *  this one is the customer's record of what they asked for. "" when the
   *  store's note box is off or the buyer left it blank. */
  customerNote?: string;
  items: OrderItem[];
  /** Raffle tickets snapshotted at placement (lib/storefront/raffle). They
   *  count in the draw once the order is confirmed. Absent = no tickets. */
  raffle?: import("@/lib/storefront/raffle").OrderRaffle;
  /** Fulfillment journey, oldest event first. Optional on legacy/demo orders. */
  statusHistory?: OrderStatusEvent[];
  /** Admin/service fee charged on this order, snapshotted SERVER-SIDE at
   *  placement from the tenant's branding.config so a later config change never
   *  rewrites what an existing order was charged. Absent on legacy orders and
   *  when the tenant's fee is off. Total = items + shipping.fee + adminFee. */
  adminFee?: { label: string; amount: number };
  /** Payment processing fee charged on this order (QR PH), snapshotted
   *  SERVER-SIDE at placement from the tenant's tagged payment method so a later
   *  config change never rewrites what an existing order was charged. Kept
   *  separate from `adminFee` because an order can carry BOTH. Absent when the
   *  customer paid by any other method, or the tenant isn't entitled.
   *  Total = items − discount + shipping.fee + adminFee + paymentFee. */
  paymentFee?: { label: string; amount: number };
  /** Discount code applied at checkout, snapshotted SERVER-SIDE at placement
   *  from the tenant's branding.config.promoCodes (re-derived, never trusted from
   *  the client) so the saved amount can't be inflated and a later code change
   *  never rewrites what an existing order received. Absent when no code was used.
   *  It REDUCES the total: Total = items − discount.amount + shipping.fee + adminFee. */
  discount?: { code: string; label: string; amount: number };
  /** How this order was placed. "reseller" means it came from a customer holding
   *  a verified reseller session, so its lines were priced through the wholesale
   *  tier. Stamped SERVER-SIDE at placement from the `sf.reseller` cookie
   *  (stampResellerOrder in actions/orders.ts) — never accepted from the client,
   *  for the same reason `imported` isn't: a buyer who could declare their own
   *  order a reseller order would be declaring their own prices. Absent on legacy
   *  rows and on every ordinary retail order, both of which read as "retail". */
  orderType?: OrderType;
  /** Group buy this order was placed under, stamped SERVER-SIDE at placement
   *  (id + name snapshot — see lib/storefront/group-buy). Null/absent = placed
   *  outside any group buy or before the module existed. */
  groupBuyId?: string | null;
  groupBuyName?: string | null;
  paymentProof: string | null;
  /** Carried over from the store's previous system instead of placed through
   *  this checkout (lib/orders/legacy-import). Counts as history and revenue
   *  like any other order, but its stock moved on the old system — so a status
   *  change never deducts or restocks it (see order-status/inventoryMove). */
  imported?: boolean;
  /** When the owner moved this order to the TRASH (ISO). Absent = a live order,
   *  which is every order that has never been deleted. A trashed order is
   *  excluded from every list, count and report until it is restored — see
   *  lib/orders/trash. Set from the DB row only, never from checkout input. */
  deletedAt?: string;
  /** Ligwak re-total (src/modules/ligwak), set from the DB row only. Absent =
   *  never allocated, and the total is computed from the lines as always. When
   *  set, `adjustedTotal` IS the order's total and `gbTotals` its breakdown. */
  gbTotals?: OrderGbTotals;
  adjustedTotal?: number;
  /** pay_later: still owed at Payment time. */
  amountDue?: number;
  /** pay_first: owed back by the store (never the QR PH fee). */
  refundDue?: number;
  refundStatus?: OrderRefundStatus;
  refundReference?: string;
  /** When the store last changed this order's lines (ISO). */
  storeEditedAt?: string;
};

export type ShippingLocation = {
  id: string;
  /** The courier this location's fee belongs to (Courier.id). A shipping
   *  location is configured per courier: the customer picks a courier first,
   *  then only that courier's locations are offered, and the fee shown is the
   *  one defined for this courier + location combination. Empty on legacy rows
   *  saved before couriers were linked (treated as "unassigned"). */
  courierId: string;
  code: string;
  name: string;
  /** The shipping fee for this location. Optional: leave it unset to make the
   *  location a label only (no per-location fee) — e.g. when the store charges a
   *  single flat shipping/admin fee instead. Absent/undefined shows just the
   *  location name at checkout (no "Free" label) and adds 0 to the order total. */
  price?: number;
  active: boolean;
};

export type Courier = {
  id: string;
  name: string;
  /** Optional tracking page URL shared with customers (e.g. LBC's tracker). */
  trackingUrl: string;
  /** Optional external booking / delivery form the customer completes BEFORE
   *  placing the order (e.g. a Lalamove booking form). Shown at checkout only
   *  while this courier is selected, and only for an entitled tenant. Unlike
   *  `trackingUrl` above this is rendered as a link, so it must be a http(s)
   *  URL — validated on save and again at render (lib/storefront/courier-booking).
   *  Absent/blank → no card is shown and checkout is unaffected. */
  bookingUrl?: string;
  active: boolean;
  /** When true, this courier needs NO shipping location or fee — the customer
   *  just pays cash on delivery (e.g. Lalamove, Maxim, same-day riders). It's
   *  offered at checkout WITHOUT a location selector, adds 0 to the total, and
   *  doesn't trigger the "no shipping location" warning in admin. Absent/false →
   *  the courier behaves normally (requires an active linked location). */
  noLocation?: boolean;
  /** The owner's note shown at checkout under the courier picker while this
   *  courier is selected (coverage, pick-up point…). Plain text; see
   *  lib/storefront/courier-note. Absent = no note. */
  note?: string;
};

export type CoaReport = {
  id: string;
  name: string;
  lab: string;
  date: string;
  purity: string;
  image: string;
  link: string;
};

export type PromoCode = {
  id: string;
  code: string;
  type: "fixed" | "percent";
  value: number;
  minPurchase: number;
  /** Dual-currency stores: a fixed code's value in USD (unset = the code
   *  doesn't apply to International orders), and the USD minimum spend. */
  usdValue?: number;
  usdMinPurchase?: number;
  usageLimit: number | null;
  used: number;
  expiry: string | null;
  active: boolean;
  /** Voucher ladder: listed in the cart as a spend target and auto-applied
   *  once the cart qualifies (FEATURES.STORE_VOUCHER_LADDER). */
  showInCart?: boolean;
  /** Valid only while the Sale Campaign is live (lib/storefront/sale-campaign). */
  campaignOnly?: boolean;
};

export type PaymentMethod = {
  id: string;
  name: string;
  account: string;
  number: string;
  qrImage: string;
  order: number;
  active: boolean;
  /** Tagged by the store owner as a QR PH account. QR PH settles through the
   *  national QR standard, which charges the MERCHANT a percentage, so a tagged
   *  method adds the processing fee to the customer's total at checkout — every
   *  other method is untouched. A tag, not a name match: a store may call the
   *  method anything, and a rename must never start or stop the charge.
   *  Absent/false on every existing method, so no store starts charging on
   *  deploy. Gated on FEATURES.STORE_QRPH_FEE. See lib/storefront/payment-fee. */
  qrph?: boolean;
  /** Optional processing rate in percent; defaults to 2. */
  qrphFeePercent?: number;
  /** Reserved for the Paid Access join fee: shown on a group buy's payment
   *  step and never at checkout. When a store tags none, the join step falls
   *  back to the checkout methods, so untagged stores behave as before.
   *  See paidAccessMethodsOf (lib/mobile/shop-checkout). */
  paidAccess?: boolean;
  /** Dual-currency stores: which cart(s) offer this method. Absent = Local
   *  only, so existing methods never appear on International orders. QR PH is
   *  never International. See lib/storefront/intl-market. */
  markets?: { local: boolean; international: boolean };
};

export type FaqItem = { q: string; a: string };
export type FaqGroup = { id: string; label: string; icon: string; items: FaqItem[] };

export type Protocol = {
  category: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes: string[];
  storage: string;
  /** Multiple protocol images (hosted on the tenant's ImageKit folder, or data
   *  URLs in demo mode). When `mode` is "image" these images *are* the protocol
   *  (e.g. dosing charts / infographics) and the written fields are hidden; in
   *  "details" mode they're an optional supplement rendered below the fields.
   *  Resolve via `resolveProtocolImages()` — never read this field directly. */
  images?: string[];
  /** @deprecated Legacy single image, kept so protocols saved before the
   *  multi-image change still render. New writes set `images` and mirror its
   *  first entry here. Readers must go through `resolveProtocolImages()`. */
  image?: string;
  /** How the owner chose to present this protocol: type the structured fields
   *  ("details", the default) or upload a single image ("image"). Left optional
   *  for backward-compat — undefined is treated as "details". */
  mode?: "details" | "image";
  // ── Per-product details (FEATURES.STORE_PROTOCOL_DETAILS) ──────────────
  // Optional structured fields, only present when the operator granted the
  // feature: storefront-brand.ts / the share-link page strip them otherwise.
  // Canonicalized by normalizeProtocolDetails (lib/storefront/protocol-details).
  /** One-line description shown under the protocol name. */
  summary?: string;
  /** General information: what the product is and what it is for. */
  overview?: string;
  /** Step-by-step how to use, one step per entry. */
  steps?: string[];
  /** Precautions / warnings, one per entry. */
  precautions?: string[];
  /** Storage after reconstitution (`storage` covers before). */
  storageAfter?: string;
  /** Uploaded product photo (ImageKit URL, or a data URL in demo mode). */
  photo?: string;
};

export type Review = {
  /** Stable id, assigned by normalizeReviews so the editor and the storefront
   *  agree on identity across saves. */
  id?: string;
  headline: string;
  title: string;
  /** The testimonial body. Styled by descStyle over Brand.reviewDescStyle. */
  subtitle: string;
  badge: string;
  image: string;
  /** Optional BEFORE photo. When set, the card shows it beside `image` as a
   *  Before / After pair (customer progress, posted with their consent). */
  beforeImage?: string;
  /** Optional progress line, e.g. "−8 kg in 10 weeks". */
  progress?: string;
  /** Legacy single product link. Kept in sync with productIds[0] by
   *  normalizeReviews so rows written before multi-connect keep working. */
  productId?: string;
  /** Every product this testimonial is connected to. A connected product shows
   *  it under its description in the quick-view detail modal (reviewsForProduct
   *  in lib/storefront/reviews). */
  productIds?: string[];
  /** Per-review description typography, layered over Brand.reviewDescStyle.
   *  Validated server-side by normalizeReviews — unset attributes inherit. */
  descStyle?: HeroFieldStyle;
};

/** Messaging channels the customer can complete an order through. The set of
 *  enabled channels + their destinations is configured per tenant by the
 *  super admin (BrandingEditor → storefront config). */
export type ContactChannelType = "whatsapp" | "telegram" | "messenger" | "viber" | "gmail" | "instagram";

export type ContactChannel = {
  type: ContactChannelType;
  /** WhatsApp / Viber: phone in international format (digits). Telegram: a
   *  username, or a phone number (resolved via t.me/+<digits>). Messenger:
   *  the page username (with or without a leading "@"). Gmail: an email address. */
  destination: string;
  enabled: boolean;
};

export type FooterSocial = { label: string; href: string; icon: string; show: boolean };
export type FooterLink = { label: string; href: string };
export type FooterColumn = { title: string; links: FooterLink[] };
export type NavItem = { label: string; href: string };

/** The brand configuration that drives storefront copy, colors and admin gating. */
export type Brand = {
  name: string;
  logoUrl: string;
  // Branded loading screen (branding.config.brandSplash). Operator-only: set on
  // the platform's per-tenant Branding page, with no store-admin counterpart.
  // Default ON — see lib/storefront/brand-splash.
  brandSplash?: BrandSplash;
  // Corner rounding for the logo everywhere it renders (header, hero logo
  // card, footer), as a border-radius percentage 0–50. Unset/0 = square (the
  // pre-feature look). Edited via the branding editor's "Logo curve" presets;
  // rendered through logoCurveCss() (src/lib/storefront/logo-curve.ts).
  logoCurve?: number;
  ctaLabel: string;
  industry: string;
  currency?: string;

  // colors (also written to --brand-* custom properties at runtime)
  main: string;
  accent: string;
  button: string;
  button2: string;
  buttonText: string;
  background: string;
  surface: string;
  text: string;
  // Header bar colors — optional overrides for the sticky site header. Unset =
  // inherit the existing behavior (background from `surface`, text from `main`/
  // `text` per element), so existing tenants are unaffected. Both are hex.
  headerBg?: string;
  headerText?: string;
  // SHOWCASE layout promise bar colours — optional. Unset = the bar's default
  // (brand text colour behind brand background text). Any plain CSS colour;
  // sanitised by promiseBarVars before it reaches the page.
  promiseBarBg?: string;
  promiseBarText?: string;
  // Storefront border overrides — optional. `borderColor` (hex) recolors every
  // --brand-border hairline/panel/card frame; `borderWidth` (px, 1–6) thickens
  // the standard 1px borders via --brand-border-width. Unset = theme default
  // border at 1px, so existing tenants are unaffected. Normalized fail-closed
  // through @/lib/storefront/brand-border on render (applyBrandStyle).
  borderColor?: string;
  borderWidth?: number;
  headingFont: string;
  bodyFont: string;
  // CTA / button label font. Optional — unset means buttons follow the body
  // font (the storefront.css default), so existing tenants are unaffected. Set
  // explicitly by a Global Font Style preset or the "Button font" picker.
  buttonFont?: string;
  // Price font — the face prices render in (product cards + detail). Optional:
  // unset means prices follow the body/sans font (the storefront.css default
  // --brand-price-font: var(--brand-body-font)), which is the SaaS-wide default.
  // Set to pin a distinct price face. Resolved via @/lib/storefront/price-font.
  priceFont?: string;

  // Per-tenant fallback photo for products with no image of their own (e.g. a
  // branded vial shot). Normalized server-side (page.tsx) through
  // @/lib/storefront/product-image; absent = the built-in SVG placeholder.
  defaultProductImage?: string;

  // NOTE: there is deliberately no `adminPassword` here. The store-admin
  // credential lives on the Tenant row (storeAdminEmail + storeAdminPasswordHash)
  // because this whole object is serialized to every storefront visitor.
  adminLoginTitle: string;
  adminLoginSub: string;

  // Announcement banner under the header (owner-managed, default off). Absent
  // until the owner configures it; normalized through @/lib/storefront/banner
  // both on save (server) and at render (client).
  banner?: StorefrontBanner;

  // Storefront notice/disclaimer modal — the per-tenant pop-up shown on every
  // visit. Two-flag entitlement gate: the super admin grants it per tenant
  // (noticeModal.operatorEnabled, platform settings page) and the store owner
  // controls day-to-day on/off + edits the copy (noticeModal.enabled, store
  // admin's Notice Modal view). Visible only when BOTH are on — no tenant gets
  // it automatically. Normalized both on save (server) and at render (client)
  // through @/lib/storefront/notice-modal. Absent → feature off.
  noticeModal?: NoticeModalConfig;

  // Announcement Pop-up — the owner's own news / new-drop / promo pop-up (store
  // admin → Announcement Pop-up). Owner-managed, default off, no operator grant.
  // Normalized on save (server) and at render through
  // @/lib/storefront/announcement-popup. Absent → off.
  announcementPopup?: StoredPopup;

  // Track-order delivery note — the per-tenant informational card shown on the
  // Track Order page, under the order-number search box. Single-flag gate: the
  // store owner switches it on + edits the copy (trackNote.enabled, store admin's
  // Track Note view). No operator entitlement — any store may use it. Normalized
  // both on save (server) and at render (client) through @/lib/storefront/
  // track-note. Absent → feature off. Business/Automated exclusive since the
  // trial system: the editor tile locks via trackNoteEntitled (visibility.ts).
  trackNote?: TrackNoteConfig;

  // Timeline — owner-written steps with the current one highlighted, shown on
  // the Track page and/or in the hero (timeline.placement). Two gates: the
  // operator grant (FEATURES.STORE_TIMELINE → timelineEntitled, which also gates
  // the store-admin editor) and the owner's timeline.enabled. Unentitled tenants
  // keep their saved steps but get enabled forced false (storefront-brand.ts).
  timeline?: TimelineConfig;
  timelineEntitled?: boolean;

  // ── Trial system (server-projected, page.tsx) ──────────────────────────────
  // JSON-safe trial window for the admin countdown banner + expiry gates.
  // Absent for every tenant not governed by a trial (legacy brands unchanged).
  trial?: BrandTrial;
  // Server-derived entitlements for the two Business-exclusive admin modules.
  // Undefined (legacy / non-entitlement render) is treated as entitled so the
  // lock only ever engages on an explicit false or an active trial.
  adminFeeEntitled?: boolean;
  trackNoteEntitled?: boolean;
  /** Operator entitlements for the two checkout extras, projected server-side in
   *  page.tsx. Both are default OFF for every tenant. Undefined counts as OFF —
   *  these fail closed, so a legacy brand blob rendered before the projection
   *  existed shows no fee and no booking card. The server re-checks each
   *  entitlement independently at placement; this flag only drives display. */
  qrphFeeEntitled?: boolean;
  courierBookingEntitled?: boolean;
  /** Promo engine (lib/storefront/voucher-ladder, free-shipping, sale-campaign),
   *  each an operator grant, default OFF, projected in storefront-brand.ts. The
   *  server re-checks every one at placement; these drive display only. */
  voucherLadderEntitled?: boolean;
  freeShippingThresholdEntitled?: boolean;
  saleCampaignEntitled?: boolean;
  /** The owner's free-shipping rule (forced off when unentitled). */
  freeShippingThreshold?: FreeShippingThreshold;
  /** The owner's Sale Campaign (forced off when unentitled). */
  saleCampaign?: SaleCampaignConfig;
  /** The campaign window, or null when no campaign can run. */
  saleCampaignWindow?: CampaignWindow | null;
  /** Operator entitlement for made-to-order products, projected server-side in
   *  page.tsx. Default OFF; undefined counts as OFF. Drives whether the store
   *  admin offers the "Made to order" control — the flag itself is already
   *  stripped from the products when this is false (stripMadeToOrder), and
   *  placement re-checks the entitlement independently. */
  madeToOrderEntitled?: boolean;
  // Operator-flagged "new feature" advertised on the trial dashboard as a
  // Business exclusive (pickFeatureSpotlight). Absent → no spotlight strip.
  featureSpotlight?: FeatureSpotlight;
  /** Paid add-ons program is ON (Super Admin → Upgrades). Gates the Unlock Features menu item. */
  unlocksEnabled?: boolean;

  // ── Subscription duration (server-projected, page.tsx) ─────────────────────
  // JSON-safe paid-subscription window for the store-admin countdown banner.
  // Absent for every tenant without an operator-set window (trial tenants and
  // legacy brands stay byte-identical — the trial banner owns trial chrome).
  subscription?: BrandSubscription;

  // Optional editorial site frame — a thin border around the whole viewport
  // plus a hairline divider under the hero, completing the "framed" look. The
  // header + category bar already carry hairlines; turning this on ties them
  // together into one frame. Owner-toggleable in the branding editor. Absent /
  // false = off, so every existing tenant is unaffected. Rendered by
  // .sf-root[data-sf-frame="on"] in storefront.css.
  siteBorder?: boolean;

  // Store-wide surface style. Absent / "classic" = solid surfaces (today's
  // look). "glass" = frosted glass: ambient brand-colour wash, translucent
  // cards, blurred header / drawers / pop-ups. Colours derive from the
  // --brand-* tokens, so it works on any theme. Normalized by
  // normalizeUiStyle (ui-style.ts); rendered by .sf-root[data-sf-ui="glass"]
  // in glass.css.
  uiStyle?: "classic" | "glass";

  // Home layout style. Absent / "classic" = the default hero → categories →
  // catalog home. Resolved server-side by resolveHomeLayout (two-ways-home.ts),
  // which is the only place that knows which layouts are sold and which are free:
  //
  //   • "two-ways" — the on-hand list + live group-buy card split (design
  //     "K Glow Store.dc.html"). A SOLD module: the OPERATOR grant
  //     (FEATURES.GB_TWO_WAYS_HOME) is the only way in, and
  //     branding.config.homeLayout can only opt back OUT ("classic").
  //   • "boutique" — the imagery-led, category-first home (hero banner → shop-by-
  //     category tiles → catalog → assurance strip → contact strip). A LAYOUT
  //     CHOICE, not a module: it re-composes config every tenant already has, so
  //     the store owner picks it themselves and no grant is involved.
  //
  // Every layout is driven entirely by the --brand-* vars.
  homeLayout?: HomeLayout;

  // The boutique layout's own slice of config — currently just the owner-typed
  // assurance strip. Absent / empty = the strip is not rendered, which is the
  // default for every tenant: this template ships no promises of its own.
  // Normalized through @/lib/storefront/boutique-home at render and on save.
  boutique?: BoutiqueConfig;

  // The Intl & Local layout's whole editable surface (branding.config.intlLocal)
  // — every heading, menu item, card, image, colour and section switch. Set by
  // storefront-brand.ts only while homeLayout is "intl-local"; normalized
  // through @/lib/storefront/intl-local/normalize on read and on save.
  intlLocal?: IntlLocalConfig;
  /** Dual-currency (Local ₱ + International USD) is live: the store is on the
   *  Intl & Local layout and hasn't switched International off. Server-stamped
   *  by storefront-brand.ts — never read branding.config.intlMarket for this. */
  dualMarket?: boolean;
  /** Set ONLY by the dev-only sample page: the checkout refuses to place an
   *  order (the page runs on a real store's host with made-up products). */
  checkoutPreviewOnly?: boolean;
  /** International checkout settings (USD shipping rates). Raw config; read
   *  through lib/storefront/intl-market. */
  intlMarket?: unknown;

  // The editorial layout's own slice of config — currently just how many
  // featured cards sit on a row (2 or 3), set by the operator. Absent = the
  // default 3, so every tenant that predates the control is unchanged.
  // Normalized through @/lib/storefront/editorial-home at render and on save.
  editorial?: EditorialConfig;

  // Section + page visibility (driven by the branding editor)
  showHeader: boolean;
  showHero: boolean;
  showCategories: boolean;
  showCatalog: boolean;
  showFooter: boolean;
  showPageTrack: boolean;
  showPageFAQ: boolean;
  showPageCOA: boolean;
  // Server-derived: is the Lab Reports (COA) page (FEATURES.STORE_COA) entitled
  // for this tenant? Operator-grantable, default OFF. Drives whether the store
  // admin even offers the "Lab Reports (COA) page" toggle. Undefined outside the
  // entitlement-aware storefront render (treated as entitled there).
  coaEntitled?: boolean;
  showPageProtocols: boolean;
  // Server-derived: is the Protocols page (FEATURES.STORE_PROTOCOLS) entitled for
  // this tenant? Operator-grantable, default OFF. Drives whether the store admin
  // even offers the "Protocols page" toggle. Undefined outside the entitlement-
  // aware storefront render (treated as entitled there).
  protocolsEntitled?: boolean;
  // Server-derived: FEATURES.STORE_PROTOCOL_DETAILS granted. Shows the extra
  // per-product fields in the Protocols editor; when false/undefined those
  // fields are already stripped from `protocols` server-side.
  protocolDetailsEntitled?: boolean;
  // Reconstitution Videos page (#videos, /videos/<key>). Server-derived in
  // storefront-brand: operator grant (FEATURES.STORE_RECON_VIDEOS) AND the owner
  // toggle (config.showPageVideos, default on) AND at least one video, so the
  // nav never links to an empty page. The manager keys off reconVideosEntitled.
  showPageVideos?: boolean;
  reconVideosEntitled?: boolean;
  reconVideos?: ReconVideo[];
  reconVideosPage?: ReconVideosPage;
  // Checkout needle-size picker (branding.config.needleChoice). Server-derived:
  // undefined unless FEATURES.STORE_NEEDLE_CHOICE is granted.
  needleChoiceEntitled?: boolean;
  needleChoice?: NeedleChoiceConfig;
  // Articles page (#articles, #articles/<slug>). Server-derived in
  // storefront-brand.ts: the blog entitlement (FEATURES.SITE_BLOG) AND the
  // owner's toggle (config.showPageArticles, default on) AND at least one
  // published post — so a store never links to an empty page. `articles` is the
  // published SUMMARIES only (no body); a post's body is fetched when opened.
  showPageArticles?: boolean;
  articlesEntitled?: boolean;
  articles?: ArticleSummary[];
  articlesTitle?: string;
  articlesIntro?: string;
  // Assessment quiz (#assessment). Server-derived: FEATURES.STORE_ASSESSMENT
  // (operator-grantable, default OFF) AND the owner's assessment.enabled.
  // `assessment` is the normalized owner config (copy + goal keyword map).
  showPageAssessment?: boolean;
  // Variation products start on their FIRST option (price + sale visible at
  // once). Default ON; `false` restores "pick an option to see the price".
  variationPreselect?: boolean;
  // Classic home: the "why us" trust strip under the catalog, built from
  // boutique.assurances. Default off, so no classic store changes on deploy.
  showTrustStrip?: boolean;
  trustStripTitle?: string;
  trustStripQuote?: string;
  assessmentEntitled?: boolean;
  assessment?: AssessmentConfig;
  showPageCalculator: boolean;
  // Server-derived: is the reconstitution calculator (FEATURES.STORE_CALCULATOR)
  // entitled for this tenant? Drives whether the store-admin even offers the
  // "Calculator page" toggle. Undefined outside the entitlement-aware storefront
  // render (treated as entitled there).
  calculatorEntitled?: boolean;
  showPageReviews: boolean;
  // Server-derived: is the Reviews page (FEATURES.STORE_REVIEWS) entitled for
  // this tenant? Operator-grantable, default OFF. Drives whether the store-admin
  // even offers the "Reviews page" toggle. Undefined outside the entitlement-
  // aware storefront render (treated as entitled there).
  reviewsEntitled?: boolean;
  /** The store's testimonials, server-hydrated from branding.config.reviews.
   *  DB-backed (saveReviewsAction) — never read from localStorage, or the
   *  owner's saved reviews would be masked by a stale copy on one device. */
  reviews?: Review[];
  /** Tenant-wide default typography for every testimonial description. A
   *  per-review descStyle layers over this (resolveReviewDescStyle). */
  reviewDescStyle?: HeroFieldStyle;
  // Reseller / merchant wholesale price list (#merchant). Default OFF — only
  // tenants that sell wholesale enable it from the store admin. Gated behind an
  // access code so the wholesale list isn't shown to regular shoppers.
  showPageMerchant?: boolean;
  // Store-admin Sales Analytics view. Derived server-side: the platform
  // entitlement (FEATURES.STORE_SALES_ANALYTICS, admin → Features) AND the
  // branding-editor toggle must both be on. Default ON for every package.
  showAdminAnalytics?: boolean;
  // Store-admin Card Studio view. Derived server-side: the platform entitlement
  // (FEATURES.STORE_CARD_STUDIO, admin → Features) AND the branding-editor
  // toggle must both be on. Default ON for every package.
  showAdminCardStudio?: boolean;
  // Store-admin Group Buy Rules view. Derived server-side from the platform
  // entitlement (FEATURES.GB_RULES, admin → Features). Default OFF.
  showAdminGroupBuy?: boolean;
  // Store-admin Smart Checkout view. Derived server-side from the platform
  // entitlement (FEATURES.STORE_SMART_CHECKOUT, admin → Features). Operator-
  // grantable, so default OFF for every tenant.
  showAdminCheckout?: boolean;
  // Store-admin Access Code manager. Derived server-side from the platform
  // entitlement (FEATURES.STORE_ACCESS_CODE, admin → Features). Operator-
  // grantable, so default OFF — hidden until the operator turns it on.
  showAdminAccessCode?: boolean;
  // Store-admin Staff Accounts manager. Derived server-side from the platform
  // entitlement (FEATURES.STORE_STAFF_ACCOUNTS, admin → Features). In the
  // Business/Automated plan ceilings (default ON there) and operator-grantable on
  // Starter — so OFF for Starter until the operator turns it on.
  showAdminStaff?: boolean;
  // Customer accounts (FEATURES.STORE_CUSTOMER_ACCOUNTS, operator-grantable,
  // default OFF). Server-projected: drives the #account page, the header's
  // Account link and the store-admin Customers view together.
  customerAccountsEnabled?: boolean;
  // My Group Buy Order (FEATURES.STORE_MY_GROUPBUY_ORDER, operator-grantable,
  // default OFF). Server-projected: drives the #my-groupbuy page, its nav link
  // and the group-buy page's "View my order" link. The lookup action re-checks
  // the entitlement, so this is presentation only.
  myGroupBuyOrderEnabled?: boolean;
  // Buyer contact & updates (FEATURES.STORE_BUYER_CONTACT, operator-grantable,
  // default OFF). Server-projected: shows the order screen's "Buyer contact &
  // update" card. The save action re-checks the entitlement.
  buyerContactEnabled?: boolean;
  /** Customer referrals granted (FEATURES.STORE_REFERRALS): shows the admin view. */
  referralsEntitled?: boolean;
  /** Granted AND the owner switched the program on: shows the My Account share card. */
  referralsLive?: boolean;
  /** The program terms for the share card (lib/storefront/referrals). */
  referralProgram?: import("@/lib/storefront/referrals").ReferralProgram;
  /** Raffle promo granted (FEATURES.STORE_RAFFLE): shows the admin view. */
  raffleEntitled?: boolean;
  /** Granted AND switched on: the promo (window included; the clock decides
   *  whether it is live). Absent = no shopper-facing raffle. */
  raffle?: import("@/lib/storefront/raffle").RafflePromo;
  // Server-projected from FEATURES.NOTIFY_ADMIN_ORDER: shows the store-admin
  // "Order Notifications" view (owner-only). Off → the view and its dashboard
  // tile are hidden and the order-alert email is never sent (admin-notify.ts
  // re-checks the same entitlement). See page.tsx projection + visibility.ts.
  showAdminOrderNotify?: boolean;
  // Server-derived from branding.config.noticeModal.operatorEnabled: shows the
  // store-admin "Notice Modal" view (owner-only). Off → the view + its dashboard
  // tile are hidden and the store owner can neither toggle nor edit the notice.
  // The modal itself additionally needs the owner's own `enabled` flag on. See
  // page.tsx projection + visibility.ts (ADMIN_VIEW_TOGGLE.notice).
  showAdminNotice?: boolean;
  // Store-admin Reseller Portal manager. Derived server-side from the platform
  // entitlement (FEATURES.STORE_RESELLER_PORTAL, admin → Features). In every
  // plan ceiling so it defaults ON; the #merchant page additionally needs an
  // access code (showPageMerchant).
  showAdminReseller?: boolean;
  /** May the owner edit the legacy per-product reseller tiers (vials only /
   *  complete set)? Server-derived from the reseller PAGE child — the surface
   *  that sells them. Separate from `showAdminReseller`, which now opens on the
   *  parent so the Reseller Portal screen can tell an owner which child is still
   *  off instead of simply not existing. Undefined = on, so a Brand assembled
   *  outside page.tsx keeps today's behavior (see isResellerPricingVisible). */
  resellerPricingEditable?: boolean;
  // Store-admin module ids (Quick Actions) that the platform operator has flagged
  // as newly available — the storefront admin shows a "New" tag next to each.
  // Server-derived from the operator-controlled feature registry (feature_registry
  // PlatformSetting) intersected with this tenant's entitled modules. See
  // storefront/visibility.ts (newModulesFor) + app/(tenant)/(storefront)/page.tsx.
  newModules?: string[];
  // Group Buy MANAGEMENT module (the "Group Buys" manager view, distinct from
  // the rules editor above). Derived server-side from the groupbuy.* feature
  // entitlements — see lib/storefront/group-buy-server. Absent = module off.
  groupBuyCaps?: GroupBuyCapabilities;
  // Per-tenant defaults for the "New group buy" form (status / duration /
  // delivery ETA). Set by the platform operator on the tenant's Features page;
  // persisted in branding.config.groupBuySettings.
  groupBuySettings?: GroupBuySettings;
  // While a group buy is live, may customers still add on-hand (non-group-buy)
  // products to the cart? Store-admin choice, persisted in
  // branding.config.groupBuyAllowOnHand. Absent = true (on-hand stays buyable).
  groupBuyAllowOnHand?: boolean;
  // When group-buy orders are paid (lib/storefront/gb-payment-mode): before
  // checkout, or after the round closes (the checkout then skips the payment
  // step for a round cart). Set only with the Group Buy module; absent = pay first.
  gbPaymentMode?: GbPaymentMode;
  // Pay-after-close's flat shipping fee, charged once per customer per round
  // (groupBuyInvoice.shippingFee). The server re-stamps the real fee.
  gbPayLaterShippingFee?: number;
  // Per-way management of the two order paths — the EFFECTIVE states, already
  // folded with groupBuyAllowOnHand and the live round server-side (see
  // lib/storefront/two-ways-mode.resolveWays). A store that sells only one way
  // (group-buy-only) hides the other here. Absent = both open.
  twoWaysMode?: TwoWaysMode;
  // The owner's shop switch (store admin → Store Status). Closed keeps the whole
  // catalog browsable — prices and all — but every buy control reads "Closed"
  // and nothing reaches the cart. Sits ABOVE twoWaysMode: that closes one order
  // path, this closes the shop. Normalized server-side via normalizeStoreStatus;
  // absent = open, so no existing tenant moves.
  storeStatus?: StoreStatus;
  // The resolved storefront gate for the live run(s): which products are covered
  // and whether on-hand products are blocked. Computed server-side in page.tsx
  // so a stale client can't bypass it; absent = no live run / module off.
  groupBuyGate?: GroupBuyStorefrontGate;
  // Public banner for the live run: name/eta shown above the catalog plus the
  // products it covers, driving the "Explore GB #N" scope toggle. Computed
  // server-side (buildGroupBuyBanner); absent = no live run / module off. Also
  // feeds the cart's two-ways rules (two-ways-cart.ts: pre-order stock
  // exemption + no mixed on-hand/GB carts) as a UX hint — the server re-derives
  // the same scope at placement, so it still never decides what can be bought.
  groupBuyBanner?: GroupBuyBanner;
  // Paid group-buy access (lib/storefront/gb-access): set ONLY when this viewer
  // is locked out of the governing round. The banner is then absent and the
  // round's products / gb prices were stripped server-side; this is all the
  // page may say about the round (name, dates, fee, the viewer's own request).
  groupBuyTeaser?: GroupBuyTeaser;
  // How many gb-TAGGED, available products the catalog holds. Computed
  // server-side (page.tsx) and 0 without the Group Buy module. Decides whether
  // the group buy page stays reachable BETWEEN rounds as a view-only pricing
  // reference (storefront/visibility.ts) — with no live round the tag is the
  // only membership signal, and a page with nothing to list must not advertise
  // itself in the nav.
  groupBuyListingCount?: number;
  // Owner-editable Group Buy storefront copy: the "How group buys work" section
  // (title + steps) and the live-round terms line, shared by the two-ways home
  // and the group-buy page. Normalized server-side from
  // branding.config.groupBuyContent; absent = the built-in default copy.
  groupBuyContent?: GroupBuyContent;
  // The Pepweb app's live group-buy strip (on/off + owner headline, message,
  // button label; blank = automatic). Normalized server-side from
  // branding.config.groupBuyLiveBanner; rendered only by the app's shop catalog.
  groupBuyLiveBanner?: GroupBuyLiveBannerConfig;
  // Hero group-buy countdown. `heroCountdownConfig` is the owner's setting
  // (on/off + optional heading, branding.config.heroCountdown) for the admin
  // editor; `heroCountdown` is the resolved timer the hero renders — absent when
  // switched off, the GB module is off, or no round is closing/opening.
  heroCountdownConfig?: HeroCountdownConfig;
  heroCountdown?: HeroCountdown;
  // Group buy slice of the Sales Analytics view. Derived server-side from
  // FEATURES.SA_SECTION_GROUP_BUYS (default-on in every plan ceiling, but only
  // meaningful while the Sales Analytics module itself is on). Absent/false =
  // the per-group-buy breakdown card is hidden.
  showAnalyticsGroupBuys?: boolean;

  headerShowBrand: boolean;
  // Show the upper-left logo mark (brand.logoUrl image, or the letter-tile
  // fallback). Default-on: checked as !== false, so existing tenants keep their
  // logo. Set false to render NO logo in the header while keeping the brand
  // text (headerShowBrand), nav, cart, and CTA.
  headerShowLogo?: boolean;
  headerShowCart: boolean;
  headerShowCta: boolean;

  heroVariant: "centered" | "split" | "editorial" | "card" | "minimal" | "spotlight" | "wordmark" | "wellness";
  // Small caps line between the headline and subtext (wellness hero). "" = hidden.
  heroEyebrow?: string;
  heroShowLogo: boolean;
  // Hero logo card size (px). Unset = the storefront.css default for the variant.
  // Larger values shrink the surrounding whitespace by enlarging the logo card.
  heroLogoSize?: number;
  heroShowChip: boolean;
  // Hide the small accent dot inside the hero chip (default true = shown).
  heroChipShowDot?: boolean;
  heroShowSub: boolean;
  heroShowCtas: boolean;
  heroShowCta2: boolean;
  heroChipLabel: string;
  heroLine1: string;
  heroLine2: string;
  heroSub: string;
  heroCta1: string;
  heroCta2: string;

  // Hero CTA link targets (edited in the store-admin Hero editor). Each button
  // links to either a page on this storefront (a route key resolved by the
  // hash router) or a custom URL. Unset = the legacy default (primary scrolls
  // to the catalog, secondary is inert), so existing tenants are unaffected.
  heroCta1LinkType?: "page" | "custom";
  heroCta1LinkPage?: string; // "home" | "catalog" | "reviews" | "faq" | "coa" | "protocols" | "calculator" | "track" | "merchant"
  heroCta1LinkUrl?: string;
  heroCta2LinkType?: "page" | "custom";
  heroCta2LinkPage?: string;
  heroCta2LinkUrl?: string;

  // Hero image mode (edited in the store-admin Hero editor). When present with
  // mode "image" AND a safe url, the whole hero becomes one uploaded banner
  // instead of the written headline/CTA layout. Unset — or image mode with no
  // image — keeps the written hero, so existing tenants are unaffected. See
  // @/lib/storefront/hero-media (covered by npm run test:hero-media).
  heroMedia?: HeroMedia;

  // Hero typography (edited in the admin "Hero" tab). All optional — anything
  // unset inherits from the theme/brand fonts and the storefront.css defaults.
  // Fonts are family names ("" / undefined = inherit); sizes are friendly keys
  // that map to responsive clamps; highlight is a hex color for the chip/accent.
  heroTitleFont?: string;
  heroTitleSize?: "sm" | "md" | "lg" | "xl";
  heroTitleWeight?: 400 | 500 | 600 | 700 | 800;
  heroBodyFont?: string;
  heroBodySize?: "sm" | "md" | "lg";
  heroAlign?: "left" | "center";
  heroHighlight?: string;

  // Per-field hero text styling (edited in the Hero copy section of the tweaks
  // panel). Each of the six hero copy elements may carry its own font / size /
  // weight / italic / transform / tracking overrides; unset attributes inherit
  // the grouped hero typography above. See HeroFieldStyle in lib/theme/tokens.
  heroFieldStyles?: Partial<Record<HeroTextField, HeroFieldStyle>>;

  catalogEyebrow: string;
  catalogTitle: string;
  catalogShowSearch: boolean;
  catalogShowSort: boolean;
  catalogShowCount: boolean;
  /** Which sort dropdown the catalog renders — "classic" (default) is today's
   *  Name / Price low-high / Price high-low menu; "simple" is the 3-option
   *  Sort by Name / Sort by Price / Sort by Best Sellers menu (HP Glow).
   *  Normalized server-side via normalizeCatalogSortStyle. */
  catalogSortStyle?: "classic" | "simple";
  /** Units sold per product id (server-computed from storefront orders via
   *  buildBestSellerCounts) — powers "Sort by Best Sellers". Only shipped when
   *  catalogSortStyle is "simple". */
  bestSellerCounts?: Record<string, number>;

  /** How the "two ways to order" home orders its ON-HAND shelf — "catalog"
   *  (default) is createdAt order; "per-vial-first" floats single per-vial
   *  listings above the multi-vial kits (K Glow). Nothing is hidden either way.
   *  Normalized server-side via normalizeOnHandOrder. */
  onHandOrder?: "catalog" | "per-vial-first";

  /** Which hero the "two ways to order" home renders — "simple" (default) is its
   *  built-in text hero; "store" uses the store's own <Hero> (variant, logo,
   *  countdown, CTAs). Normalized server-side via normalizeTwoWaysHero. */
  twoWaysHero?: "simple" | "store";
  /** How the two-ways home lays out "Ships today" — "rows" (default) compact
   *  thumbnail rows; "cards" the catalog's own photo <ProductCard>s.
   *  Normalized server-side via normalizeTwoWaysOnHandStyle. */
  twoWaysOnHandStyle?: "rows" | "cards";

  /** Footer layout — "columns" (default) is today's link-column footer;
   *  "compact" is the dark, single-row footer (logo + tagline + pill
   *  quick-links + centered "Made with ♥" line, HP Glow). Unset inherits
   *  "columns" via normalizeFooterStyle, so existing tenants are unaffected. */
  footerStyle?: "columns" | "compact";
  footerShowBrand: boolean;
  footerShowBlurb: boolean;
  footerShowSocials: boolean;
  footerShowColumns: boolean;
  footerShowLegal: boolean;
  footerBlurb: string;
  footerDisclaimer: string;
  footerCopyright: string;
  footerSocials: FooterSocial[];
  footerColumns: FooterColumn[];

  trackTitle: string;
  trackSub: string;
  trackPlaceholder: string;
  trackCta: string;
  trackBackLabel: string;

  faqTitle: string;
  faqBackLabel: string;

  coaTitle: string;
  coaVerifiedLabel: string;
  coaBackLabel: string;
  coaEmptyMsg: string;
  coaInfoTitle: string;
  coaInfoBody: string;
  coaPartners: { label: string; href: string }[];
  coaBadges: { label: string; icon: string }[];
  // Per-part text colours: part id → hex (see TEXT_COLOR_PARTS in
  // @/lib/storefront/text-colors). Unset parts keep the theme colours.
  // Sanitised by textColorsCss before it reaches the page.
  textColors?: Record<string, string>;

  protocolsEyebrow: string;
  protocolsTitle: string;
  protocolsSub: string;
  /** Owner's note shown in its own box under the Protocols title. Plain text;
   *  web addresses in it render as links (lib/storefront/linkify.ts). */
  protocolsNote?: string;
  protocolsBackLabel: string;
  protocolsGuidelinesTitle: string;
  protocolsGuidelines: { label: string; text: string }[];
  protocolsStorageTitle: string;
  protocolsStorage: { title: string; text: string }[];

  // Reconstitution / dosing calculator copy (#calculator).
  calculatorEyebrow?: string;
  calculatorTitle?: string;
  calculatorSub?: string;
  calculatorBackLabel?: string;
  calculatorDisclaimer?: string;

  reviewsTitle: string;
  reviewsBackLabel: string;

  // Merchant / reseller portal copy (the gated wholesale price list at #merchant).
  merchantTitle?: string;
  merchantEyebrow?: string;
  merchantSub?: string;
  merchantBackLabel?: string;
  merchantGateTitle?: string;
  merchantGateSub?: string;
  // The reseller access code that unlocks #merchant. Set in the store admin and
  // persisted in branding.config. Validated SERVER-SIDE (verifyResellerCodeAction)
  // and stripped from the client brand so the code itself never ships to the
  // browser. Blank → the merchant page stays locked even if showPageMerchant is on.
  /** Wholesale (MOQ) pricing is granted for this tenant (the
   *  storefront.reseller.wholesale child, ANDed with its Reseller parent). Server
   *  derived in page.tsx; drives whether cards, product pages and the cart show
   *  and apply wholesale pricing. Independent of `showPageMerchant` — a tenant
   *  can have wholesale pricing with no reseller page, and vice versa. */
  wholesalePricing?: boolean;
  /** Does THIS visitor hold a verified reseller session for this tenant? Derived
   *  server-side in page.tsx from the httpOnly `sf.reseller` cookie, so the
   *  browser can neither read nor forge it. Drives whether MerchantPage renders
   *  the password screen or the price list — and, more importantly, whether the
   *  catalog shipped alongside it carries any wholesale prices at all
   *  (wholesaleVisibleTo in lib/storefront/reseller-access.ts). */
  resellerUnlocked?: boolean;
  /** @deprecated The reseller password is never sent to the browser. It is stored
   *  as a scrypt hash in branding.config and verified server-side
   *  (verifyResellerCodeAction); page.tsx deletes both shapes off the Brand.
   *  Retained only so legacy config blobs still type-check. */
  resellerAccessCode?: string;

  // Checkout / order contact. Customers complete an order by messaging the
  // store through one of the enabled channels (no in-app payment). Configured
  // by the super admin; an empty/all-disabled list disables checkout.
  contactChannels?: ContactChannel[];
  checkoutTitle?: string;
  checkoutNote?: string;
  /** Owner wording for the checkout buttons (lib/storefront/checkout-buttons).
   *  Blank/absent fields keep the built-in labels. Not gated. */
  checkoutButtons?: Record<string, string>;
  /** The operator's own order message (lib/storefront/order-message-template).
   *  Absent or a blank body keeps the built-in message. Not gated. */
  orderMessage?: { body?: string; item?: string; itemGap?: boolean; pending?: string };
  /** Drop the Email field from checkout (see lib/storefront/checkout-fields).
   *  Absent/false = Email shown and required, as before. */
  checkoutHideEmail?: boolean;
  /** Ask for the buyer's WhatsApp number at checkout (see
   *  lib/storefront/checkout-fields). Absent/false = not asked, as before. */
  checkoutWhatsapp?: boolean;
  // Link-preview / SEO description — shown when the storefront URL is shared
  // (WhatsApp, social, search). Falls back to a generic line when blank.
  metaDescription?: string;

  // Payment methods the customer pays through (bank/e-wallet + QR). Edited in the
  // storefront #admin and persisted server-side in branding.config so every
  // device/customer sees the same configured set (not the seed defaults). Absent
  // until the store owner saves at least once → storefront falls back to seeds.
  paymentMethods?: PaymentMethod[];

  // Whether the customer must upload a proof-of-payment screenshot to complete
  // checkout when payment methods are configured. Toggled per-tenant by the
  // super admin and persisted in branding.config. Absent → treated as required
  // (the historical default); set to false to make the proof upload optional.
  requireProofOfPayment?: boolean;

  // Admin (service) fee added on top of the order total at checkout. Toggled
  // and configured per tenant from the platform settings (settings → Admin fee)
  // and the store admin's Group Buy Rules view — both edit this same key. The
  // label says what the fee is for; the charge is a flat amount or a percentage
  // of the items subtotal (mode/percent absent on legacy configs → fixed).
  // Persisted in branding.config; absent or disabled → checkout shows no fee
  // (the historical behavior). See lib/storefront/admin-fee.
  adminFee?: {
    enabled: boolean;
    label: string;
    amount: number;
    mode?: "fixed" | "percentage";
    percent?: number;
  };

  // Group Buy Rules Engine — vial minimums (per product / per order), bac water
  // limits and the cart/checkout validation toggles. Edited in the storefront
  // #admin ("Group Buy Rules", gated on the FEATURES.GB_RULES entitlement) and
  // persisted in branding.config. Absent → no rules are enforced. See
  // lib/storefront/group-buy-rules.
  groupBuyRules?: GroupBuyRules;

  // Smart Cart & Checkout Logic — cart restrictions (single order type, mixed
  // cart prevention), checkout rules (min quantity, admin fee, bac water,
  // rule-based checkout) and the customizable validation copy. Edited in the
  // storefront #admin ("Smart Checkout") and persisted in branding.config.
  // Absent → the defaults in lib/storefront/checkout-rules apply.
  checkoutRules?: CheckoutRulesConfig;

  // Protocol guide entries. Edited in the storefront #admin and persisted
  // server-side in branding.config (same mechanism as paymentMethods) so the
  // owner's edits show on every device/customer rather than only the editing
  // browser. Absent until the owner saves once → storefront falls back to seeds.
  protocols?: Protocol[];

  // FAQ groups shown on the public #faq page. Edited in the storefront #admin
  // and persisted server-side in branding.config (same mechanism as protocols)
  // so the owner's edits show on every device/customer rather than only the
  // editing browser. Absent until the owner saves once → storefront falls back
  // to the seed FAQ.
  faqGroups?: FaqGroup[];

  // Lab reports (COAs) shown on the public #coa page. Edited in the storefront
  // #admin (Lab Results) and persisted server-side in branding.config (same
  // mechanism as protocols) so the owner's reports show on every device/customer
  // rather than only the editing browser. Absent until the owner saves once →
  // storefront falls back to the seed reports.
  coaReports?: CoaReport[];

  // Couriers the store ships with (the dropdown the admin picks from when
  // saving tracking info on an order). Edited in the storefront #admin and
  // persisted server-side in branding.config (same mechanism as categories) so
  // the owner's couriers show on every device. Absent until the owner saves
  // once → admin falls back to the seed couriers.
  couriers?: Courier[];

  // Shipping locations + their fees, each linked to a courier (courierId). At
  // checkout the customer picks a courier, then one of that courier's locations,
  // and the matching fee is added to the total. Edited in the storefront #admin
  // and persisted server-side in branding.config (same mechanism as couriers) so
  // every device/customer sees the same set — not the editing browser's
  // localStorage. Absent until the owner saves once → falls back to the seeds.
  shippingLocations?: ShippingLocation[];

  // Discount / promo codes the store offers. Created in the storefront #admin
  // (Promo Codes) and persisted server-side in branding.config (same mechanism
  // as couriers) so the owner's codes are honored for every customer on every
  // device — not only the editing browser. The customer enters a code at
  // checkout; placeStorefrontOrderAction re-derives the discount from this same
  // stored set. Absent until the owner saves once → falls back to the seeds.
  promoCodes?: PromoCode[];

  // Store-owner "you received an order" email alert. The owner toggles it on and
  // sets the recipient in the storefront #admin (Order Notifications); persisted
  // server-side in branding.config. On every new order, placeStorefrontOrderAction
  // emits admin_order_placed to the tenant's PostHog so Messaging emails this
  // address (see lib/analytics/admin-notify). Gated on FEATURES.NOTIFY_ADMIN_ORDER;
  // absent/disabled → no alert. See resolveAdminNotifyEmail for the read gate.
  orderNotifications?: { enabled: boolean; email: string };

  // Storefront product categories (the tabs customers filter by, and the
  // dropdown the admin's product form offers). Edited in the storefront #admin
  // and persisted server-side in branding.config (same mechanism as protocols)
  // so the owner's categories show on every device/customer — not only the
  // editing browser. Absent until the owner saves once → storefront falls back
  // to the seed categories.
  categories?: Category[];

  // The owner-editable sort menu behind the catalog's "Sort: …" dropdown, in
  // dropdown order. Each entry is a built-in behavior (name / price / best
  // sellers / newest) or a group the owner named and assigns products to. Absent
  // until the owner saves once → seeded from the legacy catalogSortStyle, so a
  // live store's menu is unchanged on deploy day. See lib/storefront/
  // sort-categories.ts.
  sortCategories?: SortCategory[];
  // The owner's hand-arranged product order (Admin → Products ↑/↓): product ids,
  // first = top. Products not listed follow after. See lib/storefront/
  // product-order.ts.
  productOrder?: string[];
  // Admin → Categories switch: when true the shop lists products category by
  // category in the Categories order (the arrangement above applies inside each
  // category). Absent/false = off. See arrangeStoreProducts.
  productsFollowCategories?: boolean;
  // Category sections (FEATURES.STORE_CATEGORY_SECTIONS → categorySectionsEntitled,
  // server-projected, default OFF): the catalog lists every category as its own
  // section under a sticky scroll-following tab bar. categoryProductOrder is the
  // owner's product order INSIDE each category (category id → product ids),
  // kept even while the grant is off. See lib/storefront/category-sections.ts.
  categorySectionsEntitled?: boolean;
  categoryProductOrder?: Record<string, string[]>;

  // Product card design chosen in the store admin's Card Studio. Persisted in
  // branding.config (same mechanism as paymentMethods). Absent → the catalog
  // renders the classic card exactly as before, so existing tenants are
  // unaffected until the owner applies a design.
  cardDesign?: CardDesign;
  // Reusable card designs the owner saved from the Card Studio ("Save as
  // Template"). Persisted in branding.config alongside cardDesign.
  cardTemplates?: CardTemplate[];

  /** Order-number format configured by the super admin (prefix, separator, scheme, digits).
   *  Used by the storefront store to generate order numbers at checkout time. */
  orderNumberFormat?: {
    prefix: string;
    separator: string;
    scheme: "random" | "sequential";
    digits: number;
  };

  // static
  nav: NavItem[];
};
