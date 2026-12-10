/**
 * Pepbabe design pass (2026-12-02): same palette, fonts and logo as the old
 * site, presented through the platform's richer storefront options.
 *
 *   • homeLayout "showcase": promise bar, hero with a trust row, round category
 *     badges, a buyable featured shelf and a Protocols promo card
 *   • boutique.assurances: four promises taken from the old site's own copy
 *     (same-day dispatch, nationwide J&T, complete sets, protocols)
 *   • promise bar in the old footer's cocoa with petal-pink text (AA contrast)
 *   • uiStyle "glass": frosted header and drawers, tinted from the brand tokens
 *   • cardDesign: borderless, soft-shadow cards that keep the Cormorant title
 *     and the pink → blue gradient pill button
 *
 * Only these keys change; everything else in branding.config is kept.
 * Dry run by default. --apply writes; --off restores the classic home.
 *
 *   npx tsx --env-file=.env scripts/configure-pepbabe-design.ts --apply
 *
 * Direct DB write: the branding cache keeps serving the old look until a
 * Save in the admin (or the MCP branding tool) revalidates the tenant.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";
import { DEFAULT_CARD_DESIGN } from "../src/storefront/cardDesign";

const SLUG = "pepbabe";
const APPLY = process.argv.includes("--apply");
const OFF = process.argv.includes("--off");

const ASSURANCES = [
  { id: "pepbabe-dispatch", label: "Same-day dispatch", note: "Order before the cut-off and it ships on the next J&T pick-up." },
  { id: "pepbabe-delivery", label: "PH nationwide delivery", note: "J&T to Luzon, Visayas and Mindanao." },
  { id: "pepbabe-sets", label: "Complete sets", note: "Syringes, recon syringe, alcohol pads and a clear vial case." },
  { id: "pepbabe-protocols", label: "Clear protocols", note: "Dosing guides and a peptide calculator." },
];

const CARD_DESIGN = {
  ...DEFAULT_CARD_DESIGN,
  preset: "custom",
  borderEnabled: false,
  radius: 24,
  shadow: "lg",
  hover: "lift",
  titleFont: "display",
  titleWeight: 600,
  buttonStyle: "gradient",
  buttonShape: "pill",
  badgeStyle: "soft",
  imageRatio: "square",
  spacing: "cozy",
};

type Json = Record<string, unknown>;

/** Hero art: three of the store's own mascot boxes on a blush → baby-blue
 *  wash (composed from the product photos, uploaded once). Text mode keeps the
 *  written headline; the showcase hero frames this picture beside it. */
const HERO_ART = process.env.PEPBABE_HERO_ART ?? "";

function heroMedia(url: string): Json {
  return {
    mode: "text", url, alt: "Pepbabe peptide boxes with pink, lilac and blue bows",
    ratio: "standard", focus: "center", linkType: "none", linkPage: "", linkUrl: "", overlay: false, scrim: 0,
  };
}

function designPatch(current: Json, heroUrl: string): Json {
  if (OFF) return { homeLayout: "classic", uiStyle: "classic" };
  const boutique = current.boutique && typeof current.boutique === "object" && !Array.isArray(current.boutique)
    ? (current.boutique as Json)
    : {};
  return {
    homeLayout: "showcase",
    boutique: { ...boutique, assurances: ASSURANCES },
    promiseBarBg: "#5B2828",
    promiseBarText: "#FFEAF3",
    uiStyle: "glass",
    cardDesign: CARD_DESIGN,
    // The compact footer is a fixed charcoal + purple; the columns footer
    // takes the brand palette.
    footerStyle: "columns",
    ...(heroUrl ? { heroMedia: heroMedia(heroUrl) } : {}),
  };
}

async function uploadHeroArt(tenantId: string, current: Json): Promise<string> {
  const existing = (current.heroMedia as Json | undefined)?.url;
  if (typeof existing === "string" && existing) return existing;
  if (!HERO_ART || !APPLY) return "";
  const { readFileSync } = await import("node:fs");
  const { uploadTenantMedia } = await import("../src/lib/imagekit/server");
  const up = await uploadTenantMedia({
    tenantId,
    file: readFileSync(HERO_ART),
    fileName: "pepbabe-hero.jpg",
    tags: ["hero", "pepbabe-design"],
  });
  return up.url;
}

/**
 * The featured shelf and the "Our Collection" card both follow the store's
 * product order, which (never arranged) was alphabetical, so sold-out boxes
 * led the home page. Default arrangement: in-stock featured, other in-stock,
 * then sold out. Skipped once the owner has arranged products themselves.
 */
async function shelfOrder(tenantId: string, current: Json): Promise<Json> {
  if (Array.isArray(current.productOrder) && current.productOrder.length > 0) return {};
  const rows = await prisma.product.findMany({
    where: { tenantId },
    select: { id: true, name: true, stock: true, active: true, metadata: true },
    orderBy: { name: "asc" },
  });
  const isFeatured = (meta: unknown): boolean =>
    !!meta && typeof meta === "object" && (meta as Json).featured === true;
  const rank = (p: (typeof rows)[number]): number => {
    const inStock = p.active && p.stock > 0;
    if (inStock && isFeatured(p.metadata)) return 0;
    return inStock ? 1 : 2;
  };
  const ordered = [...rows].sort((a, b) => rank(a) - rank(b));
  return { productOrder: ordered.map((p) => p.id) };
}

async function main() {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: SLUG }, select: { id: true } });
  const branding = await prisma.branding.findUniqueOrThrow({ where: { tenantId: tenant.id } });
  const current = (branding.config ?? {}) as Json;
  const heroUrl = OFF ? "" : await uploadHeroArt(tenant.id, current);
  const patch = { ...designPatch(current, heroUrl), ...(OFF ? {} : await shelfOrder(tenant.id, current)) };

  console.log(`\n▶ ${SLUG} design — ${APPLY ? "APPLY" : "DRY RUN"}${OFF ? " (--off)" : ""}`);
  for (const [key, value] of Object.entries(patch)) {
    console.log(`  • ${key}: ${JSON.stringify(current[key] ?? null).slice(0, 60)} → ${JSON.stringify(value).slice(0, 80)}`);
  }
  if (!APPLY) {
    console.log("\n  DRY RUN — nothing written. Re-run with --apply.\n");
    return;
  }
  await prisma.branding.update({
    where: { tenantId: tenant.id },
    data: { config: { ...current, ...patch } as Prisma.InputJsonValue },
  });
  console.log("\n  ✓ written. Revalidate: press Save in the branding admin (cache).\n");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
