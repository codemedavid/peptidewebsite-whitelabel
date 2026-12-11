"use client";

// Single source of truth for the storefront + admin. Mirrors the design
// prototype's mutable window.PRODUCTS/CATEGORIES/… globals, but as reactive
// React state so admin edits flow through to the public pages live.
//
// Editable collections are persisted to localStorage (per the prototype, which
// "persists to disk"). The brand config is treated as static tenant defaults.

import { cartMarketOf, type Market } from "@/lib/storefront/markets";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BRAND,
  SEED_CATEGORIES,
  SEED_COA_REPORTS,
  SEED_COURIERS,
  SEED_FAQ_GROUPS,
  SEED_ORDERS,
  SEED_PAYMENT_METHODS,
  SEED_PRODUCTS,
  SEED_PROMO_CODES,
  SEED_PROTOCOLS,
  SEED_REVIEWS,
  SEED_SHIPPING_LOCATIONS,
} from "./data";
import {
  saveCardDesignAction,
  saveCardTemplatesAction,
  saveCategoriesAction,
  saveSortCategoriesAction,
  saveCoaReportsAction,
  saveReviewsAction,
  saveCouriersAction,
  saveFaqAction,
  savePaymentMethodsAction,
  savePromoCodesAction,
  saveProtocolsAction,
  saveShippingLocationsAction,
} from "@/actions/storefront-admin";
import { clampSlots } from "@/lib/storefront/raffle";
import { addToCartViolation } from "@/lib/storefront/checkout-rules";
import { brandStyleVars } from "@/lib/storefront/brand-style";
import { isOnHandBlocked, GROUP_BUY_GATE_OPEN } from "@/lib/storefront/group-buy";
import { decideWayBlock } from "@/lib/storefront/on-hand-gate";
import { qtyDelta } from "@/lib/storefront/qty-input";
import { TWO_WAYS_MODE_DEFAULT, isOnHandHidden } from "@/lib/storefront/two-ways-mode";
import { STORE_CLOSED_BLOCK_MESSAGE, isStoreClosed } from "@/lib/storefront/store-status";
import {
  gbScopeFromBanner,
  isGroupBuyPreorder,
  twoWaysAddViolation,
} from "@/lib/storefront/two-ways-cart";
import { baseProductId, makeVariationEntry } from "./checkout";
import { effectiveStock, variationStock } from "@/lib/storefront/inventory";
import {
  normalizeGroupBuyRules,
  ratioCounts,
  requiredBacWater,
} from "@/lib/storefront/group-buy-rules";
import { getStorefrontProductsAction } from "@/actions/products";
import type { CardDesign, CardTemplate } from "./cardDesign";
import {
  normalizeSortCategories,
  seedSortCategories,
  type SortCategory,
} from "@/lib/storefront/sort-categories";
import type {
  Brand,
  Category,
  CoaReport,
  Courier,
  FaqGroup,
  Order,
  PaymentMethod,
  Product,
  PromoCode,
  Protocol,
  Review,
  ShippingLocation,
} from "./types";

type Updater<T> = T | ((prev: T) => T);

export type Store = {
  brand: Brand;
  /** Live branding editor write path — setTweak('key', value) or setTweak({ … }). */
  setTweak: (keyOrEdits: keyof Brand | Partial<Brand>, val?: unknown) => void;

  /** Apply a product card design (Card Studio). Updates the live brand
   *  immediately and persists to branding.config debounced — sliders fire on
   *  every tick, so each keystroke must not become a server round-trip.
   *  `undefined` resets the tenant to the classic card. */
  setCardDesign: (design: CardDesign | undefined) => void;
  /** Persist the owner's saved card templates (Save as Template). */
  setCardTemplates: (next: Updater<CardTemplate[]>) => void;

  products: Product[];
  setProducts: (next: Updater<Product[]>) => void;
  /** Re-fetch the catalog from the DB without a full reload, so a price the
   *  owner changes mid-session shows up in the storefront and the cart (which
   *  prices from this list). Fire-and-forget; safe to call on focus/open. */
  refreshProducts: () => void;
  categories: Category[];
  setCategories: (next: Updater<Category[]>) => void;
  /** The catalog's owner-editable sort menu (branding.config.sortCategories). */
  sortCategories: SortCategory[];
  setSortCategories: (next: Updater<SortCategory[]>) => void;
  orders: Order[];
  setOrders: (next: Updater<Order[]>) => void;
  /** Orders the CUSTOMER placed in THIS browser — drives the public Track page's
   *  "your recent orders" one-tap list. Distinct from `orders` (the admin's full
   *  list, seeded with sample data), so a visitor only ever sees their own. */
  myOrders: Order[];
  setMyOrders: (next: Updater<Order[]>) => void;
  shippingLocations: ShippingLocation[];
  setShippingLocations: (next: Updater<ShippingLocation[]>) => void;
  couriers: Courier[];
  setCouriers: (next: Updater<Courier[]>) => void;
  coaReports: CoaReport[];
  setCoaReports: (next: Updater<CoaReport[]>) => void;
  promoCodes: PromoCode[];
  setPromoCodes: (next: Updater<PromoCode[]>) => void;
  paymentMethods: PaymentMethod[];
  setPaymentMethods: (next: Updater<PaymentMethod[]>) => void;
  faqGroups: FaqGroup[];
  setFaqGroups: (next: Updater<FaqGroup[]>) => void;
  protocols: Protocol[];
  setProtocols: (next: Updater<Protocol[]>) => void;
  reviews: Review[];
  setReviews: (next: Updater<Review[]>) => void;

  cart: Product[];
  addToCart: (
    product: Product,
    qty?: number,
    variation?: { name: string; price: number },
  ) => void;
  /** Set a cart line to an ABSOLUTE quantity — the typed-quantity path behind
   *  QtyField. 0 clears the line. */
  setLineQty: (
    product: Product,
    qty: number,
    variation?: { name: string; price: number },
  ) => void;
  /** Remove one unit of the product from the cart. */
  decrementCart: (productId: string) => void;
  /** Remove every unit of the product (delete the line). */
  removeLine: (productId: string) => void;
  /** Empty the cart (after a successful checkout hand-off). Clears raffle slots too. */
  clearCart: () => void;
  /** Raffle slots the shopper is buying (lib/storefront/raffle). Not cart
   *  products: checkout sends them as one server-priced "Raffle slot" line. */
  raffleSlots: number;
  setRaffleSlots: (n: number) => void;
  /** Dual-currency stores: which market's cart `cart` is, and how many units
   *  each holds. Always "local" (and an empty international cart) elsewhere. */
  cartMarket: Market;
  setCartMarket: (market: Market) => void;
  cartCounts: Record<Market, number>;

  toast: (msg: string) => void;
  toastMsg: string;
};

const StoreContext = createContext<Store | null>(null);

/** Read a JSON collection from localStorage, falling back to the seed. */
function load<T>(key: string, seed: T): T {
  if (typeof window === "undefined") return seed;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : seed;
  } catch {
    return seed;
  }
}

// Base prefix for this storefront's localStorage keys. The real namespace is
// tenant-qualified per StoreProvider instance (see `NS` below) so two tenants
// served from the SAME browser origin (shared staging/preview hosts, a
// re-pointed custom domain, apex serving a default tenant) can never read or
// overwrite each other's cached collections — especially the optimistic orders
// mirror, which carries customer PII.
const NS_BASE = "sf_v1__";

/** Apply the brand palette to --brand-* custom properties (per applyBrandStyle).
 *  Same vars the server paints first (BrandStyle), so hydration never re-colors
 *  the page; this inline copy on <html> is what live admin edits update. */
function applyBrandStyle(b: Brand) {
  if (typeof document === "undefined") return;
  const r = document.documentElement.style;
  for (const [name, value] of Object.entries(brandStyleVars(b))) {
    if (value) r.setProperty(name, value);
    else r.removeProperty(name);
  }
}

export function StoreProvider({
  children,
  brand: brandSeed = BRAND,
  products: productsSeed,
  tenantKey,
}: {
  children: ReactNode;
  brand?: Brand;
  /** Products loaded server-side from the DB (source of truth). Falls back to
   *  the design seeds only when none were provided. */
  products?: Product[];
  /** Stable per-tenant id/slug used to namespace this storefront's localStorage
   *  keys. Omitted only by the admin live-preview (single-tenant, isolation
   *  irrelevant), which falls back to the shared base prefix. */
  tenantKey?: string;
}) {
  // Tenant-qualified localStorage namespace (stable for the life of this mount).
  const NS = tenantKey ? `${NS_BASE}${tenantKey}__` : NS_BASE;
  const [brand, setBrandState] = useState<Brand>(brandSeed);
  const [products, setProductsState] = useState<Product[]>(productsSeed ?? SEED_PRODUCTS);
  // Categories load from the DB server-side (page → branding.config spread into
  // the brand prop), same as payment methods and protocols, so they're identical
  // on every device/customer. Seed defaults apply only until the owner saves once.
  const [categories, setCategoriesState] = useState<Category[]>(
    brandSeed.categories ?? SEED_CATEGORIES,
  );
  // The sort menu, same DB-backed path. Never saved → seeded from the tenant's
  // legacy catalogSortStyle, so the dropdown they have today is the dropdown
  // they keep until they deliberately edit it.
  const [sortCategories, setSortCategoriesState] = useState<SortCategory[]>(
    normalizeSortCategories(
      brandSeed.sortCategories ?? seedSortCategories(brandSeed.catalogSortStyle),
    ),
  );
  const [orders, setOrdersState] = useState<Order[]>(SEED_ORDERS);
  // Customer's own placed orders — NOT seeded (a visitor must only see orders
  // they actually placed in this browser, never the sample/admin data).
  const [myOrders, setMyOrdersState] = useState<Order[]>([]);
  // Shipping locations load from the DB server-side (page → branding.config
  // spread into the brand prop), same as couriers, so the checkout's courier +
  // location selectors offer the same set on every device. Seed defaults apply
  // until the owner saves once.
  const [shippingLocations, setShippingState] = useState<ShippingLocation[]>(
    brandSeed.shippingLocations ?? SEED_SHIPPING_LOCATIONS,
  );
  // Couriers load from the DB server-side (page → branding.config spread into
  // the brand prop), same as categories, so the order-detail dropdown is
  // identical on every device. Seed defaults apply until the owner saves once.
  const [couriers, setCouriersState] = useState<Courier[]>(
    brandSeed.couriers ?? SEED_COURIERS,
  );
  // COA reports load from the DB server-side (page → branding.config spread into
  // the brand prop), same as protocols, so the public Lab Reports page is
  // identical on every device. Seed defaults apply only until the owner saves once.
  const [coaReports, setCoaState] = useState<CoaReport[]>(
    brandSeed.coaReports ?? SEED_COA_REPORTS,
  );
  // Promo / discount codes load from the DB server-side (page → branding.config
  // spread into the brand prop), same as couriers, so the codes the owner created
  // are honored for every customer on every device — not just the editing
  // browser. Seed defaults apply only until the owner saves once.
  const [promoCodes, setPromoState] = useState<PromoCode[]>(
    brandSeed.promoCodes ?? SEED_PROMO_CODES,
  );
  // Payment methods load from the DB server-side (page.tsx spreads
  // branding.config into the brand prop), so they're identical on every device.
  // Seed defaults apply only until the owner saves the first time.
  const [paymentMethods, setPaymentsState] = useState<PaymentMethod[]>(
    brandSeed.paymentMethods ?? SEED_PAYMENT_METHODS,
  );
  // FAQ groups load from the DB server-side (page → branding.config spread into
  // the brand prop), same as protocols, so the public FAQ page is identical on
  // every device. Seed defaults apply only until the owner saves the first time.
  const [faqGroups, setFaqState] = useState<FaqGroup[]>(
    brandSeed.faqGroups ?? SEED_FAQ_GROUPS,
  );
  // Protocols load from the DB server-side (page → branding.config spread into
  // the brand prop), same as payment methods, so they're identical on every
  // device. Seed defaults apply only until the owner saves the first time.
  const [protocols, setProtocolsState] = useState<Protocol[]>(
    brandSeed.protocols ?? SEED_PROTOCOLS,
  );
  // Reviews load from the DB server-side (page → branding.config spread into the
  // brand prop), same as COA/protocols, so the owner's testimonials are identical
  // on every device. Seed defaults apply only until the owner saves once.
  const [reviews, setReviewsState] = useState<Review[]>(
    brandSeed.reviews ?? SEED_REVIEWS,
  );
  // One cart per MARKET. Every store but a dual-currency one only ever uses
  // "local", so for them this is exactly the single cart it always was. A
  // dual-currency store keeps its Local (₱) and International (USD) carts
  // apart — they check out separately, in their own currency — and `cart` is
  // whichever one the shopper has open (see lib/storefront/markets.ts).
  const [carts, setCarts] = useState<Record<Market, Product[]>>({ local: [], international: [] });
  const [cartMarket, setCartMarket] = useState<Market>("local");
  const cart = carts[cartMarket];
  const setCartFor = useCallback((market: Market, next: React.SetStateAction<Product[]>) => {
    setCarts((all) => ({
      ...all,
      [market]: typeof next === "function" ? (next as (p: Product[]) => Product[])(all[market]) : next,
    }));
  }, []);
  const setCart = useCallback(
    (next: React.SetStateAction<Product[]>) => setCartFor(cartMarket, next),
    [cartMarket, setCartFor],
  );
  const [toastMsg, setToastMsg] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hydrate from localStorage after mount (avoids SSR/client mismatch).
  useEffect(() => {
    // NOTE: brand is intentionally NOT hydrated from localStorage — it comes
    // from the DB via the server-provided `brand` prop (branding.config). A
    // stale local copy would otherwise mask what the operator saved in the
    // platform admin (e.g. a "Show legal row" toggle turned off would reappear
    // because an old cached brand still had footerShowLegal: true). Same class
    // of cross-device bug as products / payment methods below.
    // NOTE: products are intentionally NOT hydrated from localStorage — they're
    // the DB's source of truth, loaded server-side and passed in as `productsSeed`
    // (mirroring payment methods). A stale local copy would otherwise mask what
    // the owner saved / shadow another device. Writes persist via actions/products.
    // NOTE: categories are intentionally NOT hydrated from localStorage — they
    // come from the DB via the server-provided brand prop (branding.config), so
    // a stale local copy can't override what the owner saved (the cross-device
    // bug). They persist through saveCategoriesAction instead.
    // NOTE: shipping locations are intentionally NOT hydrated from localStorage —
    // they come from the DB via the server-provided brand prop (branding.config),
    // same as couriers, so a stale local copy can't override what the owner saved
    // (the cross-device bug). They persist through saveShippingLocationsAction.
    // NOTE: COA reports are intentionally NOT hydrated from localStorage — they
    // come from the DB via the server-provided brand prop (branding.config), so
    // a stale local copy can't override what the owner saved (the cross-device
    // bug). They persist through saveCoaReportsAction instead.
    setOrdersState(load(NS + "orders", SEED_ORDERS));
    setMyOrdersState(load(NS + "myorders", [] as Order[]));
    // NOTE: promo codes are intentionally NOT hydrated from localStorage — they
    // come from the DB via the server-provided brand prop (branding.config), so a
    // stale local copy can't hide a code the owner created on another device (and
    // a customer would otherwise never see the owner's codes at all). They persist
    // through savePromoCodesAction instead.
    // NOTE: payment methods are intentionally NOT hydrated from localStorage —
    // they come from the DB via the server-provided brand prop, so a stale local
    // copy can't override what the owner configured (this was the cross-device
    // checkout bug). They persist through savePaymentMethodsAction instead.
    // NOTE: FAQ groups are intentionally NOT hydrated from localStorage — they
    // come from the DB via the server-provided brand prop (branding.config), so
    // a stale local copy can't override what the owner saved (the cross-device
    // bug where FAQ edits "couldn't be saved"). They persist through
    // saveFaqAction instead.
    // NOTE: protocols are intentionally NOT hydrated from localStorage — they
    // come from the DB via the server-provided brand prop (branding.config), so
    // a stale local copy can't override what the owner saved (the cross-device
    // bug). They persist through saveProtocolsAction instead.
    // NOTE: reviews are intentionally NOT hydrated from localStorage — they come
    // from the DB via the server-provided brand prop (branding.config), so a
    // stale local copy can't override what the owner saved (the cross-device bug
    // where a store's real testimonials never left the editing browser and every
    // customer saw the SEED_REVIEWS demo rows). They persist through
    // saveReviewsAction instead.
  }, [NS]);

  useEffect(() => applyBrandStyle(brand), [brand]);

  // Live branding edits: merge in-memory and re-apply palette. NOT persisted to
  // localStorage — brand is DB-sourced (branding.config via the server prop), so
  // a cached copy would mask later operator saves (see hydration note above).
  const setTweak = useCallback(
    (keyOrEdits: keyof Brand | Partial<Brand>, val?: unknown) => {
      const edits: Partial<Brand> =
        typeof keyOrEdits === "object" && keyOrEdits !== null
          ? keyOrEdits
          : ({ [keyOrEdits]: val } as Partial<Brand>);
      setBrandState((prev) => ({ ...prev, ...edits }));
    },
    [],
  );

  // Build a setter that resolves the updater, persists, and mirrors to window.
  function makeSetter<T>(
    key: string,
    winKey: string,
    setState: React.Dispatch<React.SetStateAction<T>>,
  ) {
    return (next: Updater<T>) => {
      setState((prev) => {
        const value =
          typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        try {
          window.localStorage.setItem(NS + key, JSON.stringify(value));
        } catch {
          /* quota — non-fatal */
        }
        (window as unknown as Record<string, unknown>)[winKey] = value;
        return value;
      });
    };
  }

  // Products persist to the DB through actions/products (the admin calls them
  // directly), so this setter only updates local state + the window mirror for
  // optimistic UI — it deliberately skips localStorage so a stale local copy
  // can never shadow the server's set on the next load.
  const setProducts = useMemo<Store["setProducts"]>(
    () => (next) =>
      setProductsState((prev) => {
        const value = typeof next === "function" ? (next as (p: Product[]) => Product[])(prev) : next;
        (window as unknown as Record<string, unknown>).PRODUCTS = value;
        return value;
      }),
    [],
  );
  // Refresh the catalog from the DB without a full reload. Guards against
  // overlapping fetches and skips while the tab is hidden. The server stays
  // authoritative regardless — placeStorefrontOrderAction re-prices at checkout —
  // so a missed refresh only delays the visible update, never mischarges.
  const refreshingProducts = useRef(false);
  const refreshProducts = useCallback(() => {
    if (refreshingProducts.current) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    refreshingProducts.current = true;
    getStorefrontProductsAction()
      .then((res) => {
        if ("ok" in res && res.ok) setProducts(res.products);
      })
      .catch(() => {
        /* transient — keep the current catalog, retry on the next trigger */
      })
      .finally(() => {
        refreshingProducts.current = false;
      });
  }, [setProducts]);

  // Re-fetch when the tab regains focus / becomes visible, so a long-lived
  // storefront session never shows stale prices. No interval polling — focus is
  // the cheap signal that catches a customer returning after the owner edited
  // prices in another tab.
  useEffect(() => {
    window.addEventListener("focus", refreshProducts);
    document.addEventListener("visibilitychange", refreshProducts);
    return () => {
      window.removeEventListener("focus", refreshProducts);
      document.removeEventListener("visibilitychange", refreshProducts);
    };
  }, [refreshProducts]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- makeSetter closes over the stable per-mount NS
  const setOrders = useMemo(() => makeSetter<Order[]>("orders", "ORDERS", setOrdersState), [NS]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setMyOrders = useMemo(() => makeSetter<Order[]>("myorders", "MY_ORDERS", setMyOrdersState), [NS]);

  // Keep window mirrors fresh on every render so any global readers stay in sync.
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.PRODUCTS = products;
    w.CATEGORIES = categories;
    w.ORDERS = orders;
    w.SHIPPING_LOCATIONS = shippingLocations;
    w.COURIERS = couriers;
    w.COA_REPORTS = coaReports;
    w.PROMO_CODES = promoCodes;
    w.PAYMENT_METHODS = paymentMethods;
    w.FAQ_GROUPS = faqGroups;
    w.PROTOCOLS = protocols;
    w.REVIEWS = reviews;
  });

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 1600);
  }, []);

  // Adding is capped at the product's stock (counting what's already in the
  // cart) — the server re-validates at checkout, this just keeps the UI honest.
  const addToCart = useCallback(
    (
      product: Product,
      qty: number = 1,
      variation?: { name: string; price: number },
    ) => {
      // The owner closed the whole shop (Admin → Store Status). First guard in
      // the list because it outranks every per-product reason below: with the
      // store shut it does not matter whether this item is priced, paused, in a
      // group buy or in stock. buildProductCta already renders the button as
      // "Closed", but a stale tab or a re-add from the cart can still land here
      // — and placeStorefrontOrderAction re-checks it server-side regardless.
      if (isStoreClosed(brand.storeStatus)) {
        toast(STORE_CLOSED_BLOCK_MESSAGE);
        return;
      }
      // Price-on-request items are on hand but have no fixed price — they can't
      // be bought through the cart; the customer messages the store to order.
      if (product.priceOnRequest) {
        toast(
          isOnHandHidden(brand.twoWaysMode)
            ? `Message us for the price of ${product.name}.`
            : `${product.name} is on hand. Message us for the price.`,
        );
        return;
      }
      // Owner paused this product (Group Buys → Pricing): still listed, not
      // orderable. buildProductCta already disables the button, but a stale tab
      // or a re-add from the cart can still reach here — and
      // placeStorefrontOrderAction re-checks it server-side regardless.
      if (product.purchasable === false) {
        toast(`${product.name} isn't available right now.`);
        return;
      }
      // Group buy gate: while a run is live and the owner has on-hand sales
      // turned off, on-hand (non-group-buy) products can't be added — only the
      // group-buy products. placeStorefrontOrderAction re-checks this server-side.
      if (isOnHandBlocked(baseProductId(product), brand.groupBuyGate)) {
        toast(`${product.name} isn't part of the current group buy.`);
        return;
      }
      // Per-way gate: a store that sells only one way (group buy only) refuses
      // the other path outright — not just while a round is live. The home
      // already hides the section, but the catalog route and a stale tab can
      // still reach a product, and letting it into the cart only to bounce it
      // at the end of checkout is the worse failure. Same decision function the
      // server runs at placement, so the two can't disagree.
      // productType is the product's INTRINSIC path tag: between rounds there is
      // no round scope to classify by, and the view-only group-buy page lists
      // those pre-orders — so without the tag a closed group-buy way would let
      // one into the cart. The server re-resolves the tag from the catalog.
      const wayBlock = decideWayBlock({
        ways: brand.twoWaysMode ?? TWO_WAYS_MODE_DEFAULT,
        gate: brand.groupBuyGate ?? GROUP_BUY_GATE_OPEN,
        items: [
          {
            productId: baseProductId(product),
            name: product.name,
            productType: product.productType,
          },
        ],
      });
      if (wayBlock) {
        toast(wayBlock);
        return;
      }
      // Dual-currency stores: the product lands in ITS market's cart (an
      // International listing is a USD view — see marketCatalog), and that cart
      // opens, so a shopper never adds to one cart while looking at the other.
      const target: Market = brand.dualMarket ? cartMarketOf(product) : "local";
      const tcart = carts[target];
      const addTo = (u: React.SetStateAction<Product[]>) => {
        setCartFor(target, u);
        if (brand.dualMarket) setCartMarket(target);
      };
      // Two-ways split: on-hand items ship now, group-buy items ship after the
      // round closes — one cart never mixes the two paths. Rejected here (the
      // friendliest spot); placeStorefrontOrderAction re-checks server-side.
      const gbScope = gbScopeFromBanner(brand.groupBuyBanner ?? null);
      const mixViolation = twoWaysAddViolation(
        baseProductId(product),
        tcart.map(baseProductId),
        gbScope,
        isOnHandHidden(brand.twoWaysMode),
      );
      if (mixViolation) {
        toast(mixViolation);
        return;
      }
      // Smart Checkout cart restriction: with mixed-cart prevention on, a
      // product from a second category is rejected here (the friendliest spot —
      // before it's in the cart). Checkout re-validates server-side regardless.
      const restriction = addToCartViolation(product, tcart, brand.checkoutRules);
      if (restriction) {
        toast(restriction);
        return;
      }
      // The actual entry pushed: a variation clone (own price + composite id) when
      // an option was chosen, else the product itself. Re-adds from the cart pass a
      // clone straight through. Stock is shared across a product's variations, so
      // count every entry that resolves to the same base product.
      const entry = variation ? makeVariationEntry(product, variation) : product;
      const n = Math.max(1, Math.floor(qty));
      // Live-round group-buy products are PRE-ORDERS — the supplier order is
      // placed after the round closes, so on-hand stock never caps them (a
      // round of stock-0 products would otherwise render a dead "Join GB").
      // Judged on the product (id + gb tag) so a coversAll round exempts only
      // gb-tagged products, exactly the set checkout re-prices at gbPrice.
      // placeStorefrontOrderAction applies the same exemption server-side.
      if (isGroupBuyPreorder({ id: baseProductId(product), productType: product.productType }, gbScope)) {
        addTo((c) => [...c, ...Array.from({ length: n }, () => entry)]);
        return;
      }
      // Per-variation cap: a TRACKED variation (its own numeric stock) counts
      // only that option's own cart lines against its own pool; an untracked
      // variation or a plain product keeps the historical shared count against
      // the base column (effectiveStock resolves which applies).
      // A re-add from the cart passes the variation CLONE with no `variation`
      // argument (the clone already names its option), so read the option off
      // the entry itself — keying on `variation?.name` alone made a clone fall
      // back to the shared base column, and a sold-out dose stayed incrementable
      // while the product's base stock was positive.
      const optionName = variation?.name ?? product.variantName;
      const tracked = variationStock(product, optionName) !== undefined;
      const stock = effectiveStock(product, optionName);
      const inCart = tracked
        ? tcart.filter((p) => p.id === entry.id).length
        : tcart.filter((p) => baseProductId(p) === baseProductId(product)).length;
      const room = Math.max(0, stock - inCart);
      if (room < n) {
        toast(
          stock <= 0
            ? `${entry.name} is out of stock.`
            : `Only ${stock} of ${entry.name} in stock.`,
        );
      }
      if (room <= 0) return;
      addTo((c) => [...c, ...Array.from({ length: Math.min(n, room) }, () => entry)]);
    },
    [carts, setCartFor, toast, brand.checkoutRules, brand.groupBuyGate, brand.groupBuyBanner, brand.twoWaysMode, brand.dualMarket],
  );

  // Set a line to an ABSOLUTE quantity — what QtyField hands back when a
  // customer types a number instead of tapping "+" per piece.
  //
  // The increase delegates to addToCart so a TYPED quantity has to clear the
  // exact same gates a tapped "+" does: store closed, price-on-request, paused
  // product, the on-hand group-buy gate, the per-way block, the two-ways mix
  // rule, Smart Checkout restrictions and the stock cap (which trims to the
  // available room and toasts). Re-implementing any of that here is how a
  // shortcut like this quietly becomes a way to over-sell.
  //
  // The decrease is a local splice: the cart is a flat Product[] with one entry
  // per unit, so dropping the surplus is the whole operation.
  const setLineQty = useCallback(
    (
      product: Product,
      qty: number,
      variation?: { name: string; price: number },
    ) => {
      // Same entry identity addToCart uses, so a variation lands on its own
      // line and a re-add from the cart (which passes the clone through with no
      // `variation` argument) still targets that clone.
      const entry = variation ? makeVariationEntry(product, variation) : product;
      const target = Math.max(0, Math.floor(qty));
      const delta = qtyDelta(cart.filter((p) => p.id === entry.id).length, target);
      if (delta === 0) return;
      if (delta > 0) {
        addToCart(product, delta, variation);
        return;
      }
      setCart((c) => {
        // Recounted inside the updater rather than trusting the count from the
        // render that scheduled it, so two edits in one tick can't over-remove.
        let remove = Math.max(0, c.filter((p) => p.id === entry.id).length - target);
        return c.filter((p) => {
          if (remove > 0 && p.id === entry.id) {
            remove--;
            return false;
          }
          return true;
        });
      });
    },
    [cart, addToCart],
  );

  const decrementCart = useCallback((productId: string) => {
    setCart((c) => {
      const i = c.findIndex((p) => p.id === productId);
      if (i === -1) return c;
      const next = [...c];
      next.splice(i, 1);
      return next;
    });
  }, [setCart]);

  const removeLine = useCallback((productId: string) => {
    setCart((c) => c.filter((p) => p.id !== productId));
  }, [setCart]);

  // Raffle slots ride beside the cart, not in it: they have no catalog row, so
  // no product rule (stock, group buy, checkout rules) ever sees them.
  const [raffleSlots, setRaffleSlotsState] = useState(0);
  const setRaffleSlots = useCallback((n: number) => setRaffleSlotsState(clampSlots(n)), []);
  const clearCart = useCallback(() => {
    setCart([]);
    setRaffleSlotsState(0);
  }, [setCart]);

  // Order Ratio Control — auto-add mode. When the owner runs the peptide→bac-water
  // floor in "auto_add", keep the default bac-water line synced to the required
  // count as the cart changes: top up when short (capped at stock), trim the
  // surplus when peptides are removed. The cart is a flat Product[] (one entry per
  // unit), so we add/remove whole entries. Reconciling to EXACTLY the requirement
  // is deterministic and converges in one extra render (equal → no-op), so this
  // never loops. A residual shortfall (bac water sold out) is left for the
  // blocking ratio violation to stop at checkout. Strict/warn modes never enter.
  useEffect(() => {
    const rules = normalizeGroupBuyRules(brand.groupBuyRules);
    const r = rules.ratio;
    // Floor direction only. Under a CAP, topping the cart up to peptide × ratio
    // would manufacture the very surplus the cap blocks — the customer would be
    // handed a cart that can't check out.
    if (r.direction !== "floor") return;
    // Bac water is a local (₱) product: never auto-added to a USD cart.
    if (cartMarket !== "local") return;
    if (!rules.enabled || !r.enabled || r.mode !== "auto_add" || !r.defaultBacWaterProductId) return;
    const bacProduct = products.find((p) => p.id === r.defaultBacWaterProductId);
    if (!bacProduct) return;
    const { peptide } = ratioCounts(
      cart.map((p) => ({
        name: p.name,
        qty: 1,
        category: p.category,
        sequence: p.sequence,
        productClass: p.productClass,
      })),
    );
    const required = peptide > 0 ? requiredBacWater(rules, peptide) : 0;
    const current = cart.filter((p) => baseProductId(p) === bacProduct.id).length;
    if (current === required) return;
    setCart((c) => {
      if (required > current) {
        const room = Math.max(0, (bacProduct.stock || 0) - current);
        const toAdd = Math.min(required - current, room);
        return toAdd > 0 ? [...c, ...Array.from({ length: toAdd }, () => bacProduct)] : c;
      }
      let remove = current - required;
      return c.filter((p) => {
        if (remove > 0 && baseProductId(p) === bacProduct.id) {
          remove--;
          return false;
        }
        return true;
      });
    });
  }, [cart, cartMarket, setCart, products, brand.groupBuyRules]);

  // Payment methods persist to the DB (not localStorage) so every device sees
  // the owner's configured set. The server action gates on the storefront-admin
  // session; the local state updates optimistically and we only surface failures.
  const setPaymentMethods = useCallback(
    (next: Updater<PaymentMethod[]>) => {
      // Resolve once OUTSIDE the state updater so the save fires exactly once
      // (a side effect inside the updater would double-fire under StrictMode).
      const value =
        typeof next === "function"
          ? (next as (p: PaymentMethod[]) => PaymentMethod[])(paymentMethods)
          : next;
      setPaymentsState(value);
      // Surface failures loudly — a rejected save (e.g. no admin session) would
      // otherwise leave the UI looking saved while the DB never changed.
      savePaymentMethodsAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save payment methods: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save payment methods. Please sign in again and retry.");
        });
    },
    [toast, paymentMethods],
  );

  // Protocols persist to the DB (branding.config), not localStorage, so every
  // device/customer sees the owner's configured guide. Mirrors setPaymentMethods:
  // gated on the storefront-admin session; local state updates optimistically and
  // we only surface failures.
  const setProtocols = useCallback(
    (next: Updater<Protocol[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: Protocol[]) => Protocol[])(protocols)
          : next;
      setProtocolsState(value);
      saveProtocolsAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save protocols: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save protocols. Please sign in again and retry.");
        });
    },
    [toast, protocols],
  );

  // COA reports persist to the DB (branding.config), not localStorage, so every
  // device/customer sees the owner's lab reports. Mirrors setProtocols: gated on
  // the storefront-admin session; local state updates optimistically and we only
  // surface failures.
  const setCoaReports = useCallback(
    (next: Updater<CoaReport[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: CoaReport[]) => CoaReport[])(coaReports)
          : next;
      setCoaState(value);
      saveCoaReportsAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save lab reports: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save lab reports. Please sign in again and retry.");
        });
    },
    [toast, coaReports],
  );

  // Reviews persist to the DB (branding.config), not localStorage, so every
  // device/customer sees the owner's testimonials. Mirrors setCoaReports: gated
  // on the storefront-admin session; local state updates optimistically and we
  // only surface failures.
  const setReviews = useCallback(
    (next: Updater<Review[]>) => {
      const value =
        typeof next === "function" ? (next as (p: Review[]) => Review[])(reviews) : next;
      setReviewsState(value);
      saveReviewsAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save reviews: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save reviews. Please sign in again and retry.");
        });
    },
    [toast, reviews],
  );

  // FAQ groups persist to the DB (branding.config), not localStorage, so every
  // device/customer sees the owner's edits — this was the "FAQ can't be saved"
  // bug. Local state updates optimistically; the server save is debounced
  // because the FAQ editor fires on every keystroke (mirrors setCardDesign).
  // Failures surface via toast, like the rest.
  const faqSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setFaqGroups = useCallback(
    (next: Updater<FaqGroup[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: FaqGroup[]) => FaqGroup[])(faqGroups)
          : next;
      setFaqState(value);
      if (faqSaveTimer.current) clearTimeout(faqSaveTimer.current);
      faqSaveTimer.current = setTimeout(() => {
        saveFaqAction(value)
          .then((r) => {
            if (r && "error" in r) {
              toast(`Couldn't save FAQ: ${r.error}`);
            }
          })
          .catch(() => {
            toast("Couldn't save FAQ. Please sign in again and retry.");
          });
      }, 600);
    },
    [toast, faqGroups],
  );

  // Card design (Card Studio) persists to the DB (branding.config). The brand
  // state updates instantly so the storefront + studio previews re-render live;
  // the server save is debounced because the studio's sliders/color pickers
  // fire on every input tick. Failures surface via toast, like the rest.
  const cardSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setCardDesign = useCallback(
    (design: CardDesign | undefined) => {
      setBrandState((prev) => ({ ...prev, cardDesign: design }));
      if (cardSaveTimer.current) clearTimeout(cardSaveTimer.current);
      cardSaveTimer.current = setTimeout(() => {
        saveCardDesignAction(design ?? null)
          .then((r) => {
            if (r && "error" in r) toast(`Couldn't save card design: ${r.error}`);
          })
          .catch(() => {
            toast("Couldn't save card design. Please sign in again and retry.");
          });
      }, 600);
    },
    [toast],
  );

  // Card templates persist immediately (saves are rare — an explicit
  // "Save as Template" or a delete). As with setPaymentMethods, the updater is
  // resolved OUTSIDE setState so the save fires exactly once under StrictMode.
  const setCardTemplates = useCallback(
    (next: Updater<CardTemplate[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: CardTemplate[]) => CardTemplate[])(brand.cardTemplates ?? [])
          : next;
      setBrandState((prev) => ({ ...prev, cardTemplates: value }));
      saveCardTemplatesAction(value)
        .then((r) => {
          if (r && "error" in r) toast(`Couldn't save template: ${r.error}`);
        })
        .catch(() => {
          toast("Couldn't save template. Please sign in again and retry.");
        });
    },
    [toast, brand.cardTemplates],
  );

  // Couriers persist to the DB (branding.config), not localStorage, so the
  // order-detail dropdown offers the same list on every device. Mirrors
  // setCategories: gated on the storefront-admin session; local state updates
  // optimistically and we only surface failures.
  const setCouriers = useCallback(
    (next: Updater<Courier[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: Courier[]) => Courier[])(couriers)
          : next;
      setCouriersState(value);
      saveCouriersAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save couriers: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save couriers. Please sign in again and retry.");
        });
    },
    [toast, couriers],
  );

  // Promo codes persist to the DB (branding.config), not localStorage, so the
  // codes the owner creates are offered to every customer on every device — not
  // just the editing browser. Mirrors setCouriers: gated on the storefront-admin
  // session; local state updates optimistically and we only surface failures.
  const setPromoCodes = useCallback(
    (next: Updater<PromoCode[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: PromoCode[]) => PromoCode[])(promoCodes)
          : next;
      setPromoState(value);
      savePromoCodesAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save promo codes: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save promo codes. Please sign in again and retry.");
        });
    },
    [toast, promoCodes],
  );

  // Shipping locations persist to the DB (branding.config), not localStorage, so
  // the checkout's courier + location selectors offer the same set (and fees) on
  // every device/customer. Mirrors setCouriers: gated on the storefront-admin
  // session; local state updates optimistically and we only surface failures.
  const setShippingLocations = useCallback(
    (next: Updater<ShippingLocation[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: ShippingLocation[]) => ShippingLocation[])(shippingLocations)
          : next;
      setShippingState(value);
      saveShippingLocationsAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save shipping locations: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save shipping locations. Please sign in again and retry.");
        });
    },
    [toast, shippingLocations],
  );

  // Categories persist to the DB (branding.config), not localStorage, so every
  // device/customer sees the owner's configured tabs and the product form's
  // dropdown stays in sync. Mirrors setProtocols: gated on the storefront-admin
  // session; local state updates optimistically and we only surface failures.
  const setCategories = useCallback(
    (next: Updater<Category[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: Category[]) => Category[])(categories)
          : next;
      setCategoriesState(value);
      saveCategoriesAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save categories: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save categories. Please sign in again and retry.");
        });
    },
    [toast, categories],
  );

  // The catalog's sort menu, same persistence contract as categories above. Read
  // through seedSortCategories so a tenant who has never opened the new screen
  // still gets exactly the menu their legacy catalogSortStyle produced.
  const setSortCategories = useCallback(
    (next: Updater<SortCategory[]>) => {
      const value =
        typeof next === "function"
          ? (next as (p: SortCategory[]) => SortCategory[])(sortCategories)
          : next;
      setSortCategoriesState(value);
      saveSortCategoriesAction(value)
        .then((r) => {
          if (r && "error" in r) {
            toast(`Couldn't save sort categories: ${r.error}`);
          }
        })
        .catch(() => {
          toast("Couldn't save sort categories. Please sign in again and retry.");
        });
    },
    [toast, sortCategories],
  );

  const value: Store = {
    brand, setTweak,
    setCardDesign, setCardTemplates,
    products, setProducts, refreshProducts,
    categories, setCategories,
    sortCategories, setSortCategories,
    orders, setOrders,
    myOrders, setMyOrders,
    shippingLocations, setShippingLocations,
    couriers, setCouriers,
    coaReports, setCoaReports,
    promoCodes, setPromoCodes,
    paymentMethods, setPaymentMethods,
    faqGroups, setFaqGroups,
    protocols, setProtocols,
    reviews, setReviews,
    cart, addToCart, setLineQty, decrementCart, removeLine, clearCart, raffleSlots, setRaffleSlots,
    cartMarket, setCartMarket,
    cartCounts: { local: carts.local.length, international: carts.international.length },
    toast, toastMsg,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within <StoreProvider>");
  return ctx;
}
