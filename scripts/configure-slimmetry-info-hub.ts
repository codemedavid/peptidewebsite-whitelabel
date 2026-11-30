/**
 * Slimmetry "one-stop information hub": grant the info-hub features to the
 * slimmetry tenant ONLY (every one is outside every plan ceiling, so all other
 * tenants stay OFF) and seed safe starting config.
 *
 *   npx tsx --env-file=.env scripts/configure-slimmetry-info-hub.ts            # dry run
 *   npx tsx --env-file=.env scripts/configure-slimmetry-info-hub.ts --apply
 *   npx tsx --env-file=.env scripts/configure-slimmetry-info-hub.ts --off --apply   # revoke grants
 *
 * Config is only ever filled where UNSET, never overwritten:
 *   • protocols: [] → stops the storefront falling back to the generic SEED
 *     protocol guides (other dosing content) under Slimmetry's name.
 *   • Protocols / Reviews pages are left at their default (on): hiding them
 *     also hides their admin managers. Videos + Articles self-hide when empty.
 *   • Articles page retitled "Tips & Guides" + a nav link (hidden by the nav
 *     builder until the first post is published).
 *   • needleChoice on with the default 8 mm / 1/2" options, OPTIONAL: the app
 *     shop does not send a needle yet, so "required" would block app orders.
 *
 * Direct DB write → the 6h branding cache / 1h entitlement cache serve stale
 * until an admin Save or Super Admin toggle (see migration-script-cache-gap).
 */
import { prisma } from "../src/lib/db/prisma";
import { FEATURES } from "../src/lib/features/catalog";
import { applyFeatureWrites } from "../src/lib/tenant/feature-write";
import { DEFAULT_NEEDLE_CHOICE, normalizeNeedleChoice } from "../src/lib/storefront/needle-choice";

const SLUG = "slimmetry";
const KEYS = [
  FEATURES.STORE_PROTOCOLS,
  FEATURES.STORE_PROTOCOL_DETAILS,
  FEATURES.STORE_RECON_VIDEOS,
  FEATURES.STORE_REVIEWS,
  FEATURES.STORE_NEEDLE_CHOICE,
  FEATURES.SITE_BLOG,
] as const;
const TIPS_HREF = "#articles";

type Config = Record<string, unknown>;
type NavItem = { label: string; href: string };

function configPatch(c: Config): Config {
  const patch: Config = {};
  if (!Array.isArray(c.protocols)) patch.protocols = [];
  // Never set showPageProtocols / showPageReviews false here: visibility.ts
  // ADMIN_VIEW_TOGGLE hides the Protocols/Reviews MANAGERS with the page, so the
  // owner could not add the first entry (this happened on 2026-11-30).
  if (typeof c.articlesTitle !== "string" || !c.articlesTitle.trim()) patch.articlesTitle = "Tips & Guides";
  if (typeof c.articlesIntro !== "string" || !c.articlesIntro.trim()) {
    patch.articlesIntro = "Beginner tips, storage tips and general reminders from the Slimmetry team.";
  }
  const nav = Array.isArray(c.nav) ? (c.nav as NavItem[]) : null;
  if (nav && !nav.some((i) => i?.href === TIPS_HREF)) patch.nav = [...nav, { label: "Tips & Guides", href: TIPS_HREF }];
  if (c.needleChoice === undefined) {
    patch.needleChoice = normalizeNeedleChoice({ ...DEFAULT_NEEDLE_CHOICE, enabled: true, required: false });
  }
  return patch;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const off = process.argv.includes("--off");

  const matches = await prisma.tenant.findMany({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (matches.length !== 1) throw new Error(`Expected exactly one "${SLUG}" tenant, found ${matches.length}. Nothing changed.`);
  const tenant = matches[0];
  const branding = await prisma.branding.findUnique({ where: { tenantId: tenant.id }, select: { config: true } });
  if (!branding) throw new Error("Slimmetry has no Branding row. Nothing changed.");
  const config = (branding.config ?? {}) as Config;
  const patch = off ? {} : configPatch(config);

  console.log(`${apply ? "APPLY" : "DRY RUN"} for ${tenant.name} (${tenant.id})`);
  console.log(`Features → ${off ? "revoke" : "grant"}: ${KEYS.join(", ")}`);
  console.log("Config keys to fill (unset only):", JSON.stringify(patch, null, 2));
  if (!apply) return console.log("\nNo changes made. Re-run with --apply.");

  await applyFeatureWrites(tenant.id, KEYS.map((key) => ({ key, enabled: !off, matchesPlanDefault: off })));
  if (Object.keys(patch).length > 0) {
    // Atomic jsonb merge: only the named top-level keys change.
    await prisma.$executeRaw`UPDATE branding SET config = COALESCE(config, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb WHERE "tenantId" = ${tenant.id}`;
  }

  const rows = await prisma.tenantFeatureOverride.findMany({
    where: { tenantId: tenant.id, feature: { key: { in: [...KEYS] } } },
    select: { enabled: true, feature: { select: { key: true } } },
  });
  console.log("Overrides now:", rows.map((r) => `${r.feature.key}=${r.enabled}`).join(", "));
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
