/**
 * Provision `pepbabe` — Pepbabe, migrated off its old Vite + Supabase site
 * (pepbabe.vercel.app, Supabase otgtvdyvfuxdygtvhote) onto the whitelabel.
 *
 * Reads the exported legacy tables (.migration/pepbabe-2026-12-02/*.json, pulled
 * off the old project's public REST API) and maps them with the pure core in
 * src/lib/migration/legacy-store.ts. Writes:
 *   • Tenant (pro, active). Order numbers keep the old BRC-#### random series.
 *   • Branding: the old site's look (see "Brand" below) plus catalog config:
 *     categories, payment methods, J&T zones, FAQ (from the faqs table),
 *     93 protocols, 1 lab report (COA page hidden, as on the old site), WhatsApp.
 *   • TenantSettings
 *   • 29 products, upserted by `leg-…` SKU so a re-run updates in place
 *   • the logo, uploaded to the tenant's ImageKit folder
 *   • feature overrides that match the old site (protocols on; reviews, blog,
 *     timeline, admin fee off)
 *
 * Product images and payment QR codes still point at the OLD project after this
 * script. Re-host them next with
 *   npx tsx --env-file=.env scripts/rehost-hpglow-images.ts --tenant=<id> --host=otgtvdyvfuxdygtvhote.supabase.co --apply
 * Orders: scripts/import-legacy-orders.ts --tenant=pepbabe --rest=.migration/pepbabe-2026-12-02/orders.json --rehost-proofs --apply
 *
 * SAFE BY DEFAULT: dry run unless --apply. An existing branding config is left
 * alone unless --force-branding is passed (products/tenant row still upsert).
 *
 * ── Brand (measured off the live site, 2026-12-02) ──────────────────────────
 *   Blush page #FFF7FB · cocoa text #5B2828 · bubblegum pink #F593BC → baby
 *   blue #82BBF0 gradient buttons · dark cocoa footer #2D1212.
 *   Type: Cormorant Garamond headings, DM Sans body.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";
import { hexToHslTriple } from "../src/lib/theme/color";
import { BRAND } from "../src/storefront/data";
import type { Brand, CoaReport, Courier, FaqGroup, NavItem, Protocol, ShippingLocation } from "../src/storefront/types";
import {
  mapLegacyCategories,
  mapLegacyPaymentMethods,
  mapLegacyProduct,
  type LegacyCategoryRow,
  type LegacyPaymentMethodRow,
  type LegacyProductRow,
} from "../src/lib/migration/legacy-store";
import { productToDbWrite, slugify, uniqueize } from "../src/lib/storefront/product-mapping";
import { FEATURES } from "../src/lib/features/catalog";
import { applyFeatureWrites } from "../src/lib/tenant/feature-write";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const FORCE_BRANDING = args.includes("--force-branding");

const SLUG = "pepbabe";
const NAME = "Pepbabe";
const TAGLINE = "Peptide Power, Babe Energy";
const PLAN_KEY = "pro";
const EXPORT_DIR = join(process.cwd(), ".migration", "pepbabe-2026-12-02");
const LOGO_SOURCE = "https://pepbabe.vercel.app/pepbabe-logo.png";
const CURRENCY_SYMBOL = "₱";
const CURRENCY_ISO = "PHP";
const WHATSAPP = "639300340661";

const COLORS = {
  pink: "#F593BC",
  pinkDeep: "#E25C95",
  blue: "#82BBF0",
  blush: "#FFF7FB",
  white: "#FFFFFF",
  cocoa: "#5B2828",
  petal: "#FCD3E5",
} as const;
const HEADING_FONT = "Cormorant Garamond";
const BODY_FONT = "DM Sans";

// ── Shipping: the old J&T zones ─────────────────────────────────────────────
const JNT_ID = "jnt";
const COURIERS: Courier[] = [
  { id: JNT_ID, name: "J&T Express", trackingUrl: "https://www.jtexpress.ph/index/query/gzquery.html?bills=", active: true },
];
const SHIPPING_LOCATIONS: ShippingLocation[] = [
  { id: "jnt-luzon", courierId: JNT_ID, code: "LUZON", name: "Luzon & Metro Manila", price: 120, active: true },
  { id: "jnt-visayas", courierId: JNT_ID, code: "VISAYAS", name: "Visayas", price: 150, active: true },
  { id: "jnt-mindanao", courierId: JNT_ID, code: "MINDANAO", name: "Mindanao", price: 200, active: true },
];

/** The "Shipping schedule" card on the old home page, kept as an FAQ answer. */
const SHIPPING_SCHEDULE =
  "J&T Express pick-ups are Tuesday, Thursday and Saturday. Cut-off is 12pm, pick-up is 4–5pm, and there is no pick-up on Sundays. Kindly plan your orders accordingly.\n\nOur small box fits perfectly in a J&T medium pouch.";

const NAV: NavItem[] = [
  { label: "Products", href: "#catalog" },
  { label: "Track Order", href: "#track" },
  { label: "FAQ", href: "#faq" },
  { label: "Protocols", href: "#protocols" },
];

// ── Legacy rows this script maps itself (no shared mapper yet) ──────────────
type LegacyFaqRow = { id: string; question: string; answer: string; category: string | null; order_index: number | null; is_active: boolean | null };
type LegacyProtocolRow = {
  id: string; name: string; category: string | null; dosage: string | null; frequency: string | null;
  duration: string | null; notes: string[] | null; storage: string | null; sort_order: number | null; active: boolean | null;
};
type LegacyCoaRow = { id: string; product_name: string; laboratory: string | null; test_date: string | null; purity_percentage: number | null; image_url: string | null };

const FAQ_ICON: Record<string, string> = {
  "PRODUCT & USAGE": "product",
  "ORDERING & PACKAGING": "product",
  "PAYMENT METHODS": "payment",
  "SHIPPING & DELIVERY": "shipping",
};

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, "and");
}

function mapFaqs(rows: readonly LegacyFaqRow[]): FaqGroup[] {
  const groups = new Map<string, FaqGroup>();
  const sorted = rows.filter((r) => r.is_active !== false).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  for (const r of sorted) {
    const cat = (r.category ?? "GENERAL").trim().toUpperCase();
    const group = groups.get(cat) ?? { id: slugify(cat), label: titleCase(cat), icon: FAQ_ICON[cat] ?? "product", items: [] };
    groups.set(cat, { ...group, items: [...group.items, { q: r.question.trim(), a: r.answer.trim() }] });
  }
  const shipping = groups.get("SHIPPING & DELIVERY");
  if (shipping) {
    groups.set("SHIPPING & DELIVERY", {
      ...shipping,
      items: [...shipping.items, { q: "What is the shipping schedule?", a: SHIPPING_SCHEDULE }],
    });
  }
  return [...groups.values()];
}

function mapProtocols(rows: readonly LegacyProtocolRow[]): Protocol[] {
  return rows
    .filter((r) => r.active !== false)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((r) => ({
      category: (r.category ?? "").trim(),
      name: r.name.trim(),
      dosage: (r.dosage ?? "").trim(),
      frequency: (r.frequency ?? "").trim(),
      duration: (r.duration ?? "").trim(),
      notes: (r.notes ?? []).map((n) => n.trim()).filter(Boolean),
      storage: (r.storage ?? "").trim(),
      mode: "details" as const,
    }));
}

/** The old COA row's image_url is a lab VERIFY link, not a certificate scan. */
function mapCoa(rows: readonly LegacyCoaRow[]): CoaReport[] {
  return rows.map((r) => ({
    id: r.id,
    name: r.product_name.trim(),
    lab: (r.laboratory ?? "").trim(),
    date: r.test_date ?? "",
    purity: r.purity_percentage ? `${r.purity_percentage}%` : "",
    image: "",
    link: (r.image_url ?? "").trim(),
  }));
}

function readJson<T>(table: string): T[] {
  const parsed: unknown = JSON.parse(readFileSync(join(EXPORT_DIR, `${table}.json`), "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`${table}.json is not an array`);
  return parsed as T[];
}

function buildConfig(parts: {
  categories: Brand["categories"];
  paymentMethods: Brand["paymentMethods"];
  faq: FaqGroup[];
  protocols: Protocol[];
  coa: CoaReport[];
}): Brand {
  return {
    ...BRAND,
    name: NAME,
    logoUrl: "", // the Branding.logoUrl COLUMN owns the logo
    logoCurve: 50,
    ctaLabel: "Shop Now",
    industry: "peptides",
    currency: CURRENCY_SYMBOL,

    main: COLORS.cocoa, // headings were cocoa on the old site
    accent: COLORS.pink,
    button: COLORS.pink,
    button2: COLORS.blue, // the old buttons were a pink → blue gradient
    buttonText: COLORS.white,
    background: COLORS.blush,
    surface: COLORS.white,
    text: COLORS.cocoa,
    headerBg: COLORS.white,
    headerText: COLORS.cocoa,
    borderColor: COLORS.petal,
    borderWidth: 1,

    headingFont: HEADING_FONT,
    bodyFont: BODY_FONT,
    buttonFont: BODY_FONT,
    priceFont: BODY_FONT,

    heroVariant: "centered",
    heroShowLogo: true,
    heroShowChip: true,
    heroChipLabel: TAGLINE,
    heroLine1: "Glow Up with Us,",
    heroLine2: "Babe!",
    heroHighlight: COLORS.pink,
    heroSub: "We deliver peptides for the modern babe nationwide across the Philippines.",
    heroCta1: "Shop Peptides",
    heroCta1LinkType: "page",
    heroCta1LinkPage: "catalog",
    heroCta2: "View Protocols",
    heroCta2LinkType: "page",
    heroCta2LinkPage: "protocols",

    nav: NAV,
    categories: parts.categories,
    paymentMethods: parts.paymentMethods,
    requireProofOfPayment: true,
    couriers: COURIERS,
    shippingLocations: SHIPPING_LOCATIONS,
    promoCodes: [],
    faqGroups: parts.faq,
    coaReports: parts.coa,
    showPageCOA: false, // the old site had its COA page switched off
    protocols: parts.protocols,
    showPageProtocols: true,
    protocolsTitle: "Protocols",

    contactChannels: [
      { type: "whatsapp", destination: WHATSAPP, enabled: true },
      { type: "telegram", destination: "", enabled: false },
      { type: "messenger", destination: "", enabled: false },
      { type: "viber", destination: "", enabled: false },
      { type: "gmail", destination: "", enabled: false },
      { type: "instagram", destination: "", enabled: false },
    ],
    checkoutTitle: "Complete your order",
    checkoutNote: "Payment first, COD is not supported. Upload your proof and we'll confirm your order on WhatsApp.",

    footerStyle: "compact",
    footerBlurb: "Peptide power, babe energy.",
    footerSocials: [{ label: "WhatsApp", href: `https://wa.me/${WHATSAPP}`, icon: "whatsapp", show: true }],
    footerColumns: [
      {
        title: "Resources",
        links: [
          { label: "Protocols", href: "#protocols" },
          { label: "FAQ", href: "#faq" },
          { label: "Track Order", href: "#track" },
          { label: "Product Catalog", href: "#catalog" },
        ],
      },
    ],
    metaDescription:
      "Pepbabe: cute, lab-tested peptides for the modern babe. Pharmaceutical-grade, third-party tested, delivered nationwide.",
  } as Brand;
}

async function uploadLogo(tenantId: string): Promise<string> {
  const { uploadTenantMedia } = await import("../src/lib/imagekit/server");
  const res = await fetch(LOGO_SOURCE);
  if (!res.ok) throw new Error(`logo download failed: HTTP ${res.status}`);
  const up = await uploadTenantMedia({
    tenantId,
    file: Buffer.from(await res.arrayBuffer()),
    fileName: "pepbabe-logo.png",
    tags: ["logo", "legacy-import"],
  });
  return up.url;
}

/** Old site: protocols + FAQ + track order; no reviews, blog, timeline or admin fee. */
async function applyFeatures(tenantId: string, planId: string): Promise<void> {
  const want: Record<string, boolean> = {
    [FEATURES.STORE_PROTOCOLS]: true,
    [FEATURES.STORE_COA]: true, // granted so the owner can turn the page on; hidden by showPageCOA
    [FEATURES.STORE_CALCULATOR]: true,
    [FEATURES.STORE_REVIEWS]: false,
    [FEATURES.SITE_BLOG]: false,
    [FEATURES.STORE_TIMELINE]: false,
    [FEATURES.STORE_ADMIN_FEE]: false,
    [FEATURES.STORE_TRACK_NOTE]: false,
  };
  const planRows = await prisma.planFeature.findMany({
    where: { planId, feature: { key: { in: Object.keys(want) } } },
    select: { feature: { select: { key: true } } },
  });
  const inPlan = new Set(planRows.map((r) => r.feature.key));
  await applyFeatureWrites(
    tenantId,
    Object.entries(want).map(([key, enabled]) => ({ key, enabled, matchesPlanDefault: inPlan.has(key) === enabled })),
  );
}

async function main() {
  const legacyProducts = readJson<LegacyProductRow>("products");
  const { categories, idMap } = mapLegacyCategories(readJson<LegacyCategoryRow>("categories"));
  const paymentMethods = mapLegacyPaymentMethods(readJson<LegacyPaymentMethodRow>("payment_methods"));
  const faq = mapFaqs(readJson<LegacyFaqRow>("faqs"));
  const protocols = mapProtocols(readJson<LegacyProtocolRow>("protocols"));
  const coa = mapCoa(readJson<LegacyCoaRow>("coa_reports"));
  const products = legacyProducts.map((row) => mapLegacyProduct(row, [], idMap, CURRENCY_SYMBOL));

  console.log(`\n▶ ${NAME} (${SLUG}) — ${APPLY ? "APPLY" : "DRY RUN"}\n`);
  console.log(`  categories  ${categories.map((c) => c.label).join(" · ")}`);
  console.log(`  products    ${products.length} (${products.filter((p) => !p.available).length} hidden, ${products.filter((p) => !p.image).length} without a photo, ${products.filter((p) => !p.category).length} uncategorised)`);
  console.log(`  payments    ${paymentMethods.map((m) => m.name).join(" · ")}`);
  console.log(`  shipping    J&T ×${SHIPPING_LOCATIONS.length} zones`);
  console.log(`  faq         ${faq.map((g) => `${g.label} (${g.items.length})`).join(" · ")}`);
  console.log(`  protocols   ${protocols.length}`);
  console.log(`  coa         ${coa.length} (page hidden)`);

  if (!APPLY) {
    console.log(`\n  DRY RUN — nothing written. Re-run with --apply.\n`);
    return;
  }

  const plan = await prisma.plan.findUnique({ where: { key: PLAN_KEY } });
  if (!plan) throw new Error(`Plan not seeded: ${PLAN_KEY}`);

  // The old site numbered orders BRC-<4 random digits>; customers still hold them.
  const orderNumberFormat = { prefix: "BRC", separator: "-", scheme: "random", digits: 4 };
  const tenant = await prisma.tenant.upsert({
    where: { slug: SLUG },
    update: { name: NAME, planId: plan.id, orderNumberFormat },
    create: { name: NAME, slug: SLUG, status: "active", planId: plan.id, orderNumberFormat },
  });
  console.log(`\n  ✓ tenant ${tenant.id}`);

  const existingBranding = await prisma.branding.findUnique({ where: { tenantId: tenant.id } });
  const hasConfig = !!existingBranding?.config && Object.keys(existingBranding.config as object).length > 0;
  if (hasConfig && !FORCE_BRANDING) {
    console.log("  • branding already configured — left alone (pass --force-branding to overwrite)");
  } else {
    const config = buildConfig({ categories, paymentMethods, faq, protocols, coa }) as unknown as Prisma.InputJsonValue;
    const branding = {
      themeId: "peach-blossom",
      colors: {
        main: hexToHslTriple(COLORS.cocoa),
        accent: hexToHslTriple(COLORS.pink),
        button: hexToHslTriple(COLORS.pink),
        buttonText: hexToHslTriple(COLORS.white),
        background: hexToHslTriple(COLORS.blush),
        surface: hexToHslTriple(COLORS.white),
        text: hexToHslTriple(COLORS.cocoa),
      },
      fonts: { heading: HEADING_FONT, body: BODY_FONT },
      radius: "1rem",
      config,
    };
    await prisma.branding.upsert({
      where: { tenantId: tenant.id },
      update: branding,
      create: { tenantId: tenant.id, logoUrl: "", ...branding },
    });
    console.log("  ✓ branding");
  }

  if (!existingBranding?.logoUrl) {
    try {
      const logoUrl = await uploadLogo(tenant.id);
      await prisma.branding.update({ where: { tenantId: tenant.id }, data: { logoUrl } });
      console.log(`  ✓ logo → ${logoUrl}`);
    } catch (err) {
      console.log(`  ! logo not uploaded (${(err as Error).message}) — upload it from the store admin`);
    }
  }

  const settings = { storeName: NAME, currency: CURRENCY_ISO };
  await prisma.tenantSettings.upsert({
    where: { tenantId: tenant.id },
    update: settings,
    create: { tenantId: tenant.id, ...settings },
  });

  const existing = await prisma.product.findMany({ where: { tenantId: tenant.id }, select: { sku: true, slug: true } });
  const slugBySku = new Map(existing.map((p) => [p.sku, p.slug]));
  const takenSlugs = new Set(existing.map((p) => p.slug).filter((s): s is string => !!s));
  for (const p of products) {
    const sku = p.id; // mapLegacyProduct set id = legacySku(uuid)
    const slug = slugBySku.get(sku) ?? uniqueize(slugify(p.name), takenSlugs);
    takenSlugs.add(slug);
    const write = productToDbWrite(p, CURRENCY_ISO, CURRENCY_SYMBOL) as unknown as Prisma.ProductUncheckedCreateInput;
    await prisma.product.upsert({
      where: { tenantId_sku: { tenantId: tenant.id, sku } },
      update: { ...write, slug },
      create: { ...write, tenantId: tenant.id, sku, slug },
    });
  }
  const count = await prisma.product.count({ where: { tenantId: tenant.id } });
  console.log(`  ✓ products upserted (${products.length}) — tenant now has ${count}`);

  await applyFeatures(tenant.id, plan.id);
  console.log("  ✓ features (protocols/coa/calculator on; reviews/blog/timeline/admin fee/track note off)");

  console.log(`\n  Next: re-host images, import orders (see header).`);
  console.log(`  Live at https://${SLUG}.${(process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "pepweb.store").replace(/:\d+$/, "")}\n`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
