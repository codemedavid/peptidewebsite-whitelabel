/**
 * Add VR Jonina's three new glutathione products (owner request 2026-12-01):
 * Tatiomax 2500mg, Glutax 2000000GX, Aqua Skin Fine Gold III.
 *
 * Shape: base price = one vial (with its own sale price), plus two NAMED
 * options — "Vial (with free Vit C)" at the base price, so the storefront does
 * not add a nameless "Standard" pill, and the "Per Box" option with its own
 * sale price (metadata.variations[].salePrice).
 *
 * Products are created as DRAFTS (hidden) until their photos are attached;
 * pass --publish to create them live instead. Re-running skips any product
 * whose name already exists for the tenant, so it never stacks duplicates —
 * an existing product only gets the spec options it is missing (2026-12-02:
 * the 5-vial / 10-vial packs), and its other options are left untouched.
 *
 *   npx tsx scripts/add-vrjonina-glutathione-dec.ts            # dry run
 *   npx tsx scripts/add-vrjonina-glutathione-dec.ts --apply    # write (drafts)
 */

import "dotenv/config";

import type { Prisma } from "@prisma/client";

import { prisma } from "../src/lib/db/prisma";
import { withTenant } from "../src/lib/db/tenant-client";
import {
  productToDbWrite,
  slugify,
  uniqueize,
} from "../src/lib/storefront/product-mapping";
import type { Product } from "../src/storefront/types";

const SLUG = "vrjonina";
const GLUTATHIONE_CATEGORY = "cat1794671564533_tm8ra";
const DEFAULT_STOCK = 20;
const VIAL_OPTION = "Vial (with free Vit C)";

const argv = process.argv.slice(2);
const APPLY = argv.includes("--apply");
const PUBLISH = argv.includes("--publish");

type Spec = {
  name: string;
  description: string;
  vial: { price: number; sale: number };
  /** The in-between pack (half box / a third of a box), listed between vial and box. */
  pack: { name: string; price: number; sale: number };
  box: { name: string; price: number; sale: number };
};

type VariationRow = { name: string; price: number; salePrice?: number };

const SPECS: readonly Spec[] = [
  {
    name: "Tatiomax 2500mg Reduced Glutathione with free vit c",
    description:
      "Tatiomax 2500 mg reduced glutathione, lyophilized powder for injection (I.M./I.V.). Made in Japan. Box of 10 vials.",
    vial: { price: 999, sale: 799 },
    // Half the box, rounded down to the peso (₱9,999 / ₱7,999 ÷ 2).
    pack: { name: "5 vials (with free Vit C)", price: 4999, sale: 3999 },
    box: { name: "Per Box – 10 vials with 1 free box Vitamin C", price: 9999, sale: 7999 },
  },
  {
    name: "Glutax 2000000GX DualNA Premium Recombinated Cell with free vit c",
    description:
      "Glutax 2000000GX DualNA Premium Recombinated Cell by Dermedical Skin Sciences. Glutathione with recombinated stem cell, collagen, multivitamin and ultra white elements.",
    vial: { price: 699, sale: 399 },
    // Half the box, rounded down to the peso (₱6,999 / ₱2,999 ÷ 2).
    pack: { name: "5 vials (with free Vit C)", price: 3499, sale: 1499 },
    box: { name: "Per Box – with 1 free box Vitamin C", price: 6999, sale: 2999 },
  },
  {
    name: "Aqua Skin Fine Gold III DualNA Cell Complex Whitening with free vit c",
    description:
      "Aqua Skin Fine Gold III DualNA Cell Complex Whitening by Skinnic Lab Suisse. Micromolecule powder, I.M./I.V.",
    vial: { price: 399, sale: 199 },
    // A third of the 30-vial box (₱11,970 / ₱4,899 ÷ 3).
    pack: { name: "10 vials with 1 free box Vitamin C", price: 3990, sale: 1633 },
    box: { name: "Per Box – 30 vials with 3 free boxes Vitamin C", price: 11970, sale: 4899 },
  },
];

function toProduct(spec: Spec): Product {
  return {
    id: "",
    name: spec.name,
    description: spec.description,
    price: spec.vial.price,
    discountEnabled: true,
    discountPrice: spec.vial.sale,
    category: GLUTATHIONE_CATEGORY,
    stock: DEFAULT_STOCK,
    available: PUBLISH,
    image: "",
    featured: false,
    productClass: "other",
    variations: specVariations(spec),
  } as unknown as Product;
}

function specVariations(spec: Spec): VariationRow[] {
  return [
    { name: VIAL_OPTION, price: spec.vial.price, salePrice: spec.vial.sale },
    { name: spec.pack.name, price: spec.pack.price, salePrice: spec.pack.sale },
    { name: spec.box.name, price: spec.box.price, salePrice: spec.box.sale },
  ];
}

/**
 * Options for a product that already exists: any spec option it lacks is
 * inserted in spec order; options it already has (or the owner added by hand)
 * are kept exactly as they are. Returns null when nothing is missing.
 */
function withMissingOptions(current: VariationRow[], spec: Spec): VariationRow[] | null {
  const have = new Set(current.map((v) => v.name.trim().toLowerCase()));
  const wanted = specVariations(spec);
  if (wanted.every((v) => have.has(v.name.toLowerCase()))) return null;
  const extras = current.filter(
    (v) => !wanted.some((w) => w.name.toLowerCase() === v.name.trim().toLowerCase()),
  );
  const ordered = wanted.map(
    (w) => current.find((v) => v.name.trim().toLowerCase() === w.name.toLowerCase()) ?? w,
  );
  return [...ordered, ...extras];
}

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG }, select: { id: true } });
  if (!tenant) throw new Error(`Tenant "${SLUG}" not found`);

  await withTenant(tenant.id, async (db) => {
    const existing = await db.product.findMany({
      select: { id: true, name: true, slug: true, sku: true, metadata: true },
    });
    const names = new Set(existing.map((r) => r.name.trim().toLowerCase()));
    const slugSet = new Set(existing.map((r) => r.slug).filter((s): s is string => !!s));
    const skuSet = new Set(existing.map((r) => r.sku));

    for (const spec of SPECS) {
      if (names.has(spec.name.toLowerCase())) {
        const row = existing.find((r) => r.name.trim().toLowerCase() === spec.name.toLowerCase())!;
        const meta = (row.metadata ?? {}) as Record<string, unknown>;
        const current = Array.isArray(meta.variations) ? (meta.variations as VariationRow[]) : [];
        const next = withMissingOptions(current, spec);
        if (!next) {
          console.log(`SKIP (up to date): ${spec.name}`);
          continue;
        }
        console.log(`${APPLY ? "UPDATE" : "WOULD UPDATE"} options: ${spec.name}`);
        for (const v of next) console.log(`  - ${v.name}: ₱${v.price}${v.salePrice ? ` → ₱${v.salePrice}` : ""}`);
        if (APPLY) {
          await db.product.update({
            where: { id: row.id },
            data: { metadata: { ...meta, variations: next } as unknown as Prisma.InputJsonValue },
          });
        }
        continue;
      }
      const write = productToDbWrite(toProduct(spec), "PHP", "₱");
      const base = slugify(spec.name);
      const slug = uniqueize(base, slugSet);
      const sku = uniqueize(base.toUpperCase(), skuSet);
      slugSet.add(slug);
      skuSet.add(sku);

      console.log(`${APPLY ? "CREATE" : "WOULD CREATE"}: ${spec.name}`);
      console.log(`  slug=${slug} status=${write.status} stock=${write.stock} price=₱${write.priceCents / 100}`);
      console.log(`  metadata=${JSON.stringify(write.metadata)}`);
      if (!APPLY) continue;

      const row = await db.product.create({
        data: {
          tenantId: tenant.id,
          sku,
          slug,
          name: write.name,
          description: write.description,
          priceCents: write.priceCents,
          currency: write.currency,
          stock: write.stock,
          status: write.status,
          active: write.active,
          images: write.images as unknown as Prisma.InputJsonValue,
          metadata: write.metadata as unknown as Prisma.InputJsonValue,
        },
        select: { id: true },
      });
      console.log(`  id=${row.id}`);
    }
  });

  if (!APPLY) console.log("\nDry run — pass --apply to write.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
