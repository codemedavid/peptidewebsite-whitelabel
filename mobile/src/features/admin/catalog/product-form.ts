import { RESELLER_MIN_QTY, type CatalogProduct, type ProductClass, type ProductMarket, type Variation } from "./model";

/**
 * The product editor's form state and the exact payload saveProductAction
 * expects — a line-for-line port of AdminAddProduct.tsx's state seeding and
 * `save()` (src/storefront/admin/). Numbers stay strings while editing so a
 * field can be cleared; `toSavePayload` coerces them the way the website does.
 *
 * The payload is the WHOLE product: a key left out reads as "cleared" on the
 * server, so fields this form has no control for (priceOnRequest,
 * sizes, per-option group prices) are carried through from the loaded product.
 */

export type InclusionDraft = { name: string; qty: string };

export type VariationDraft = {
  name: string;
  price: string;
  stock: string;
  gbPrice: string;
  /** This option's own sale price; "" = not on sale. */
  salePrice: string;
  image: string;
  /** Photos beyond the main one, in gallery order. */
  extraImages?: string[];
  /** false = option off sale (set on the website's Inventory screen). */
  available?: boolean;
  /**
   * What this option ships with, one item per line ("Complete set includes: …").
   * undefined = no list (the "+ What's included" button shows); "" = list open
   * but empty. Same states as AdminAddProduct.tsx.
   */
  includes?: string;
  /** International (USD) price; "" = not sold internationally. */
  usdPrice: string;
  /** Supplier kit size — no editor on web or app; carried so a save can't erase it. */
  kitSize?: number;
};

export type ProductDraft = {
  name: string;
  description: string;
  category: string;
  sortCategory: string;
  price: string;
  purity: string;
  molecularWeight: string;
  cas: string;
  storage: string;
  sequence: string;
  productClass: "" | ProductClass;
  isSet: boolean;
  inclusions: InclusionDraft[];
  variations: VariationDraft[];
  stock: string;
  featured: boolean;
  available: boolean;
  /** false = listed but not orderable ("Not available" button). */
  purchasable: boolean;
  freeShipping: boolean;
  madeToOrder: boolean;
  discountOn: boolean;
  discount: string;
  /** Sale price (and option sale prices) only while the Sale Campaign is live. */
  saleCampaignOnly: boolean;
  isGroupBuy: boolean;
  gbPrice: string;
  resellerVials: string;
  resellerSet: string;
  resellerMin: string;
  wholesaleOn: boolean;
  wholesaleMoq: string;
  wholesalePrice: string;
  image: string;
  /** The product's photos beyond the main one, in gallery order. */
  extraImages: string[];
  /** Dual-currency stores: which shop(s) it sells in + its USD prices. */
  market: ProductMarket;
  usdPrice: string;
  usdDiscountPrice: string;
  /** Vials per supplier kit (group-buy-only stores); "" = not set. */
  vialsPerKit: string;
};

const s = (n: number | null | undefined): string => (typeof n === "number" && Number.isFinite(n) ? String(n) : "");
/** Number(v) || 0 — the website's coercion for every numeric field. */
export const toNum = (v: string): number => Number(v) || 0;

export const PRODUCT_CLASSES: { value: "" | ProductClass; label: string }[] = [
  { value: "", label: "Auto (detect by name)" },
  { value: "peptide", label: "Peptide" },
  { value: "bacWater", label: "Bacteriostatic water" },
  { value: "other", label: "Other (accessory)" },
];

/** Seed the form from a product (or blank for a new one) — the website's useState defaults. */
export function draftFromProduct(p: CatalogProduct | null, firstCategoryId: string): ProductDraft {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    category: p?.category || firstCategoryId,
    sortCategory: p?.sortCategory ?? "",
    price: s(p?.price ?? 0),
    // Scientific details are not editable in the app; existing values round-trip.
    purity: p?.purity?.replace("%", "") || "",
    molecularWeight: p?.molecularWeight ?? "",
    cas: p?.cas ?? "",
    storage: p?.storage ?? "",
    sequence: p?.sequence ?? "",
    productClass: p?.productClass ?? "",
    isSet: p?.isSet === true,
    inclusions: (p?.inclusions ?? []).map((i) => ({ name: i.name, qty: String(i.qty) })),
    variations: (p?.variations ?? []).map((v) => ({
      name: v.name,
      price: s(v.price),
      stock: s(v.stock),
      gbPrice: s(v.gbPrice),
      salePrice: s(v.salePrice),
      image: v.image ?? "",
      ...(v.extraImages?.length ? { extraImages: v.extraImages } : {}),
      ...(v.available === false ? { available: false } : {}),
      ...(v.includes ? { includes: v.includes } : {}),
      usdPrice: s(v.usdPrice),
      ...(v.kitSize ? { kitSize: v.kitSize } : {}),
    })),
    stock: s(p?.stock ?? 0),
    featured: p?.featured === true,
    available: p?.available !== false,
    purchasable: p?.purchasable !== false,
    freeShipping: p?.freeShipping === true,
    // Seeded from the product even when the owner isn't entitled, so an edit
    // saves the flag back unchanged instead of silently clearing it.
    madeToOrder: p?.madeToOrder === true,
    discountOn: p?.discountEnabled === true,
    discount: s(p?.discountPrice ?? 0),
    saleCampaignOnly: p?.saleCampaignOnly === true,
    isGroupBuy: p?.productType === "gb",
    gbPrice: s(p?.gbPrice ?? 0),
    resellerVials: s(p?.reseller?.vialsOnly ?? 0),
    resellerSet: s(p?.reseller?.completeSet ?? 0),
    resellerMin: s(p?.reseller?.minQty ?? RESELLER_MIN_QTY),
    // Never auto-enabled: a product with no rule starts OFF.
    wholesaleOn: p?.wholesale?.enabled === true,
    wholesaleMoq: s(p?.wholesale?.moq),
    wholesalePrice: s(p?.wholesale?.price),
    image: p?.image ?? "",
    extraImages: p?.extraImages ?? [],
    // Seeded even where the store has no control for them, so a save writes
    // them back unchanged — the server rebuilds the product from the payload.
    market: p?.market ?? "local",
    usdPrice: s(p?.usdPrice),
    usdDiscountPrice: s(p?.usdDiscountPrice),
    vialsPerKit: s(p?.vialsPerKit),
  };
}

/**
 * Extras allowed per product or variation — src/lib/storefront/product-photos.ts
 * MAX_PHOTOS_PER_ITEM (10) minus the main photo. The server re-caps anyway.
 */
export const MAX_EXTRA_PHOTOS = 9;

/**
 * Promote an extra photo to main; the old main moves into the extras in its
 * place (AdminAddProduct's onMakeMain). A local data: preview is never kept.
 */
export function makeMainPhoto(main: string, extras: readonly string[], url: string): { image: string; extraImages: string[] } {
  const keepMain = main && !main.startsWith("data:") ? [main] : [];
  return { image: url, extraImages: [...keepMain, ...extras.filter((u) => u !== url)] };
}

/** Named options with no positive price — they'd sell for free (unpricedVariationNames). */
export function unpricedVariationNames(items: readonly VariationDraft[]): string[] {
  return items
    .filter((it) => it.name.trim() !== "")
    .filter((it) => {
      const price = it.price.trim();
      if (price === "") return true;
      const n = Number(price);
      return !Number.isFinite(n) || n <= 0;
    })
    .map((it) => it.name.trim());
}

/** An enabled wholesale rule needs BOTH a positive MOQ and price, or save is blocked. */
export function wholesaleError(d: ProductDraft): string {
  if (!d.wholesaleOn) return "";
  if (toNum(d.wholesaleMoq) <= 0) return "Set a minimum order quantity above 0 to turn wholesale pricing on.";
  if (toNum(d.wholesalePrice) <= 0) return "Set a wholesale price above 0 to turn wholesale pricing on.";
  return "";
}

/** A wholesale price at or above the cheapest retail price saves, but never applies. */
export function wholesaleWarning(d: ProductDraft, fmt: (n: number) => string): string {
  if (!d.wholesaleOn || wholesaleError(d)) return "";
  const variationPrices = d.variations.map((v) => toNum(v.price)).filter((n) => n > 0);
  const lowest = variationPrices.length ? Math.min(...variationPrices) : toNum(d.price);
  if (lowest <= 0 || toNum(d.wholesalePrice) < lowest) return "";
  return variationPrices.length
    ? `This is not below the ${fmt(lowest)} cheapest option price, so it will never apply to that option.`
    : `This is not below the ${fmt(lowest)} retail price, so it will never apply.`;
}

/** Why Save is unavailable, in the order a seller would fix it. Empty = can save. */
export function saveBlockers(d: ProductDraft): string[] {
  const out: string[] = [];
  if (!d.name.trim()) out.push("Add a product name.");
  if (!d.category) out.push("Choose a category.");
  if (!(Number(d.price) >= 0)) out.push("Enter a valid base price.");
  const unpriced = unpricedVariationNames(d.variations);
  if (unpriced.length) out.push(`Set a price for ${unpriced.join(", ")}. An option without a price would be sold for free.`);
  const w = wholesaleError(d);
  if (w) out.push(w);
  return out;
}

/** Build the saveProductAction payload — the website's `save()` object, key for key. */
export function toSavePayload(d: ProductDraft, initial: CatalogProduct | null, currency: string): CatalogProduct {
  const variations = d.variations
    .map((v): Variation => {
      const base: Variation = { name: v.name.trim(), price: toNum(v.price) };
      // Blank stock = shares the base stock (no key); a number tracks its own.
      const withStock = v.stock.trim() !== "" ? { ...base, stock: Math.max(0, Math.floor(toNum(v.stock))) } : base;
      // The option's group price rides along only when positive — the server's
      // rule. The website editor has no control for it (Group Buys → Pricing
      // sets it) and its payload drops it; we carry it so an edit here can't
      // wipe a price set there.
      const gb = toNum(v.gbPrice);
      const withGb = gb > 0 ? { ...withStock, gbPrice: gb } : withStock;
      // The option's own sale price — positive only (the storefront honours it
      // only below the option's price; see activeVariationSale on the website).
      const sale = toNum(v.salePrice);
      const withSale = sale > 0 ? { ...withGb, salePrice: sale } : withGb;
      const image = v.image.trim();
      const withImage = image ? { ...withSale, image } : withSale;
      // The server rebuilds each variation from the payload, so the extras
      // must ride along or they'd be erased.
      const withExtras = v.extraImages?.length ? { ...withImage, extraImages: v.extraImages } : withImage;
      // The option's packing list ("Complete set includes: …"), trimmed like the
      // website's save(). The server rebuilds each variation from this payload,
      // so it must ride along or an app save would wipe the storefront's list.
      const includes = (v.includes ?? "").trim();
      const withIncludes = includes ? { ...withExtras, includes } : withExtras;
      // USD price + kit size: the server names both, so a dropped key erases them.
      const usd = toNum(v.usdPrice);
      const withUsd = usd > 0 ? { ...withIncludes, usdPrice: usd } : withIncludes;
      const withKit = v.kitSize ? { ...withUsd, kitSize: v.kitSize } : withUsd;
      // An option switched off on the website's Inventory screen stays off.
      return v.available === false ? { ...withKit, available: false } : withKit;
    })
    .filter((v) => v.name);

  return {
    // A temporary id on create, as on the website: the server treats an id it
    // can't find as a create and returns the real one.
    id: initial?.id || `p${Date.now()}`,
    name: d.name.trim(),
    description: d.description.trim(),
    category: d.category,
    ...(d.sortCategory ? { sortCategory: d.sortCategory } : {}),
    price: toNum(d.price),
    currency,
    purity: d.purity ? `${d.purity}%` : "",
    molecularWeight: d.molecularWeight,
    cas: d.cas,
    storage: d.storage,
    sequence: d.sequence,
    // Not editable on the website form, but the server rebuilds metadata from
    // the payload — omitting it would erase a legacy "sizes" label.
    ...(initial?.sizes ? { sizes: initial.sizes } : {}),
    ...(d.productClass ? { productClass: d.productClass } : {}),
    isSet: d.isSet,
    inclusions: d.inclusions.map((i) => ({ name: i.name, qty: Number(i.qty) || 1 })),
    variations,
    stock: toNum(d.stock),
    featured: d.featured,
    available: d.available,
    freeShipping: d.freeShipping,
    madeToOrder: d.madeToOrder,
    discountPrice: d.discountOn ? toNum(d.discount) : 0,
    discountEnabled: d.discountOn,
    productType: d.isGroupBuy ? "gb" : "onhand",
    gbPrice: d.isGroupBuy ? toNum(d.gbPrice) : 0,
    // Its own "Can be ordered" switch (Group Buys → Pricing flips it too, but
    // a store without the Group Buy module never sees that screen).
    purchasable: d.purchasable,
    // Carried through untouched — set in Group Buys → Pricing, never here.
    priceOnRequest: initial?.priceOnRequest === true,
    // Always sent (the payload is the WHOLE product). The switch only shows
    // with the Sale Campaign grant; without it the draft keeps the saved value,
    // so an app save never turns a campaign-only sale into an all-year one.
    saleCampaignOnly: d.saleCampaignOnly,
    reseller: { vialsOnly: toNum(d.resellerVials), completeSet: toNum(d.resellerSet), minQty: toNum(d.resellerMin) },
    // Sent whole so the numbers round-trip while the toggle is off.
    wholesale: { enabled: d.wholesaleOn, moq: toNum(d.wholesaleMoq), price: toNum(d.wholesalePrice) },
    image: d.image || null,
    extraImages: d.extraImages,
    // Dual-currency market + USD prices and the kit size: every admin save
    // funnels through one normalizer that names them, so they ride along whole.
    market: d.market,
    ...(toNum(d.usdPrice) > 0 ? { usdPrice: toNum(d.usdPrice) } : {}),
    ...(toNum(d.usdDiscountPrice) > 0 ? { usdDiscountPrice: toNum(d.usdDiscountPrice) } : {}),
    ...(toNum(d.vialsPerKit) > 0 ? { vialsPerKit: Math.floor(toNum(d.vialsPerKit)) } : {}),
  };
}

/**
 * Photos added while there's no main photo: the first becomes main, so a
 * product never has photos yet shows none on its card.
 */
export function withMainPhoto(main: string, extras: string[]): { image: string; extraImages: string[] } {
  if (main || !extras.length) return { image: main, extraImages: extras };
  const [first, ...rest] = extras;
  return { image: first, extraImages: rest };
}

// ── variation presets (src/storefront/admin/variation-presets.ts) ────────────

/** Longest packing list a variation may store — src/lib/storefront/variations.ts MAX_INCLUDES_LENGTH. */
export const MAX_INCLUDES_LENGTH = 1000;

export const VARIATION_PRESETS = ["Vials only", "Complete set"] as const;

const norm = (name: string) => name.trim().toLowerCase();

export const blankVariation = (name = ""): VariationDraft => ({ name, price: "", stock: "", gbPrice: "", salePrice: "", image: "", usdPrice: "" });

/** Add a preset once: names a blank row if there is one, else appends. */
export function applyVariationPreset(items: readonly VariationDraft[], preset: string): VariationDraft[] {
  if (items.some((it) => norm(it.name) === norm(preset))) return [...items];
  const blank = items.findIndex((it) => norm(it.name) === "");
  if (blank !== -1) return items.map((it, i) => (i === blank ? { ...it, name: preset } : it));
  return [...items, blankVariation(preset)];
}

/**
 * Spread a batch of uploaded photos across the options: by FILENAME first
 * ("silk-barbie.jpg" → "Silk Barbie"), then filling rows that still have no
 * photo, in order. Never overwrites a photo the seller already placed.
 */
export function assignVariationImages(
  items: readonly VariationDraft[],
  uploads: readonly { fileName: string; url: string }[],
): VariationDraft[] {
  const key = (v: string) => v.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const next = items.map((it) => ({ ...it }));
  const claimed = new Set<number>();
  const leftovers: string[] = [];
  for (const upload of uploads) {
    const wanted = key(upload.fileName);
    const at = next.findIndex((it, i) => !claimed.has(i) && it.name.trim() !== "" && key(it.name) === wanted);
    if (at === -1) {
      leftovers.push(upload.url);
      continue;
    }
    next[at] = { ...next[at], image: upload.url };
    claimed.add(at);
  }
  for (const url of leftovers) {
    const at = next.findIndex((it, i) => !claimed.has(i) && it.name.trim() !== "" && !it.image.trim());
    if (at === -1) break;
    next[at] = { ...next[at], image: url };
    claimed.add(at);
  }
  return next;
}
