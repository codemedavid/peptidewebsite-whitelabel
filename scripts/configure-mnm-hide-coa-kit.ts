/**
 * ONE-SHOT tenant config for `mnm-pepsabuy` (2026-12-01): not every product has
 * a COA, so the owner wanted the "COA ✓ · third-party tested" line and the
 * "X of 10 vials, N more to complete the kit" bar off the group-buy cards.
 * Sets branding.config.groupBuyContent.showCoaNote / showKitProgress = false;
 * the rest of the copy is kept. Owner can flip them back in
 * Admin → Group Buys → Storefront copy.
 *
 * Dry run by default. `--apply` writes.
 *
 *   npx tsx --env-file=.env scripts/configure-mnm-hide-coa-kit.ts [--apply]
 *
 * After --apply the storefront serves its cached config until something busts
 * the tenant cache (admin Save or redeploy — see migration-script-cache-gap).
 */
import { PrismaClient, Prisma } from "@prisma/client";
import { normalizeGroupBuyContent } from "../src/lib/storefront/gb-content";

const prisma = new PrismaClient({
  datasources: { db: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL } },
});

const SLUG = "mnm-pepsabuy";
const APPLY = process.argv.includes("--apply");

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: SLUG },
    select: { id: true, branding: { select: { config: true } } },
  });
  if (!tenant) throw new Error(`tenant ${SLUG} not found`);
  const config = (tenant.branding?.config ?? {}) as Record<string, unknown>;
  const before = normalizeGroupBuyContent(config.groupBuyContent);
  const after = normalizeGroupBuyContent({ ...before, showCoaNote: false, showKitProgress: false });

  console.log("before:", JSON.stringify({ joinLabel: before.joinLabel, showCoaNote: before.showCoaNote, showKitProgress: before.showKitProgress }));
  console.log("after: ", JSON.stringify({ joinLabel: after.joinLabel, showCoaNote: after.showCoaNote, showKitProgress: after.showKitProgress }));
  if (!APPLY) {
    console.log("\nDry run — pass --apply to write.");
    return;
  }
  const next = { ...config, groupBuyContent: after } as Prisma.InputJsonValue;
  await prisma.branding.update({ where: { tenantId: tenant.id }, data: { config: next } });
  console.log("\nApplied.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
