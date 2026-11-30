/**
 * vrjonina → Glass UI style (Brand.uiStyle, src/lib/storefront/ui-style.ts).
 *
 * One atomic jsonb_set on branding.config, so it touches ONLY the uiStyle key
 * and cannot clobber a concurrent admin save of any other setting.
 *
 *   npx tsx --env-file=.env scripts/configure-vrjonina-glass.ts          # show current
 *   npx tsx --env-file=.env scripts/configure-vrjonina-glass.ts --apply  # set "glass"
 *   npx tsx --env-file=.env scripts/configure-vrjonina-glass.ts --off    # back to "classic"
 *
 * Note: a direct DB write can't bust the storefront's unstable_cache; the live
 * page picks it up on the next admin "Save branding" or cache expiry.
 */
import { PrismaClient } from "@prisma/client";
import { normalizeUiStyle, type UiStyle } from "../src/lib/storefront/ui-style";

const SLUG = "vrjonina";
const prisma = new PrismaClient();

async function readUiStyle(tenantId: string): Promise<unknown> {
  const rows = await prisma.$queryRaw<{ v: unknown }[]>`
    SELECT config->'uiStyle' AS v FROM branding WHERE "tenantId" = ${tenantId}`;
  return rows[0]?.v ?? null;
}

async function main() {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!tenant) throw new Error(`Tenant "${SLUG}" not found`);

  const before = await readUiStyle(tenant.id);
  console.log(`${tenant.name}: uiStyle = ${JSON.stringify(before)} (renders ${normalizeUiStyle(before)})`);

  const target: UiStyle | null = process.argv.includes("--apply")
    ? "glass"
    : process.argv.includes("--off")
      ? "classic"
      : null;
  if (!target) return;

  const updated = await prisma.$executeRaw`
    UPDATE branding
       SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{uiStyle}', to_jsonb(${target}::text), true)
     WHERE "tenantId" = ${tenant.id}`;
  if (updated !== 1) throw new Error(`Expected to update 1 branding row, updated ${updated}`);

  const after = await readUiStyle(tenant.id);
  if (normalizeUiStyle(after) !== target) throw new Error(`Verify failed: stored ${JSON.stringify(after)}`);
  console.log(`✓ uiStyle → ${JSON.stringify(after)}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
