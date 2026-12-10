/**
 * Pepbabe owner requests, 2026-12-10.
 *
 *   1. Tirzepatide: one listing with 15mg / 30mg options instead of two
 *      separate products. The 15mg row becomes "Tirzepatide Complete Set" with
 *      two tracked options (each keeps its own price, stock and photo). The
 *      30mg row is ARCHIVED, never deleted, so the imported orders that
 *      reference it still link. 60mg stays its own product.
 *   2. Protocols: every protocol switched to photo mode so the owner only has
 *      to upload a photo. Safe before any photo exists: isImageOnlyProtocol
 *      keeps showing the typed fields until an image is uploaded.
 *
 * (COA photos need no data change: once the owner uploads a certificate photo,
 * the COA page opens it on the page instead of the lab's website.)
 *
 * Dry run by default. --apply writes.
 *
 *   npx tsx --env-file=.env scripts/pepbabe-requests-2026-12-10.ts --apply
 *
 * Direct DB write: the storefront keeps serving cached data until an admin
 * Save, or locally: stop dev, rm -rf .next/cache/fetch-cache, restart.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";

const APPLY = process.argv.includes("--apply");
const SLUG = "pepbabe";
const TR15_SKU = "leg-4526b7b098ae";
const TR30_SKU = "leg-850a7ab4415a";
const MERGED_NAME = "Tirzepatide Complete Set";

type Json = Record<string, unknown>;

async function mergeTirzepatide(tenantId: string): Promise<void> {
  const [tr15, tr30] = await Promise.all([
    prisma.product.findFirst({ where: { tenantId, sku: TR15_SKU } }),
    prisma.product.findFirst({ where: { tenantId, sku: TR30_SKU } }),
  ]);
  if (!tr15 || !tr30) throw new Error("Tirzepatide 15mg/30mg rows not found");

  const meta = (tr15.metadata ?? {}) as Json;
  if (Array.isArray(meta.variations) && meta.variations.length > 0) {
    console.log(`  Tirzepatide already has options, skipped: ${JSON.stringify(meta.variations)}`);
    return;
  }

  const firstImage = (images: unknown): string | undefined =>
    Array.isArray(images) && typeof images[0] === "string" ? images[0] : undefined;
  const variations = [
    { name: "15mg", price: tr15.priceCents / 100, stock: tr15.stock, image: firstImage(tr15.images) },
    { name: "30mg", price: tr30.priceCents / 100, stock: tr30.stock, image: firstImage(tr30.images) },
  ];
  const totalStock = tr15.stock + tr30.stock;
  console.log(`  "${tr15.name}" → "${MERGED_NAME}"`);
  for (const v of variations) console.log(`    option ${v.name} · ₱${v.price} · stock ${v.stock}`);
  console.log(`    base price ₱${tr15.priceCents / 100} (= 15mg), base stock ${totalStock}`);
  console.log(`  "${tr30.name}" → archived (hidden; order history keeps linking)`);

  if (!APPLY) return;
  await prisma.$transaction([
    prisma.product.update({
      where: { id: tr15.id },
      data: {
        name: MERGED_NAME,
        stock: totalStock,
        metadata: { ...meta, variations } as Prisma.InputJsonValue,
      },
    }),
    prisma.product.update({
      where: { id: tr30.id },
      data: { active: false, status: "archived" },
    }),
  ]);
}

async function protocolsToPhotoMode(tenantId: string): Promise<void> {
  const branding = await prisma.branding.findUnique({ where: { tenantId } });
  const config = (branding?.config ?? {}) as Json;
  const protocols = Array.isArray(config.protocols) ? (config.protocols as Json[]) : [];
  const toFlip = protocols.filter((p) => p.mode !== "image").length;
  console.log(`  ${protocols.length} protocols, ${toFlip} switching to photo mode`);
  if (!APPLY || toFlip === 0) return;

  const next = protocols.map((p) => ({ ...p, mode: "image" }));
  if (next.length !== protocols.length) throw new Error("protocol count changed, aborting");
  await prisma.branding.update({
    where: { tenantId },
    data: { config: { ...config, protocols: next } as Prisma.InputJsonValue },
  });
}

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG } });
  if (!tenant) throw new Error(`tenant ${SLUG} not found`);
  console.log(`${APPLY ? "APPLY" : "DRY RUN"} · ${tenant.name}\n`);

  console.log("1. Tirzepatide options");
  await mergeTirzepatide(tenant.id);
  console.log("\n2. Protocols → photo mode");
  await protocolsToPhotoMode(tenant.id);

  console.log(
    APPLY
      ? "\nDone. Next: press Save on any store-admin branding screen (or locally: stop dev, rm -rf .next/cache/fetch-cache, restart) so the storefront drops its cache."
      : "\nDry run only. Re-run with --apply to write.",
  );
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
