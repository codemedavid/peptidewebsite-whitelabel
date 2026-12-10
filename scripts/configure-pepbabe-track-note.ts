/**
 * Pepbabe Track Order page: the old site's "Shipping schedule" card, carried over
 * into the platform's Track Note (src/lib/storefront/track-note.ts).
 *
 * Copy taken from the owner's screenshot (2026-12-10):
 *   PH Nationwide Delivery · J&T Express
 *   Tuesday, Thursday and Saturday · Cut-off 12pm · Pick up 4–5pm · No pick up on Sundays
 *   Luzon ₱120 · Visayas ₱150 · Mindanao ₱200
 *   "Kindly plan your orders accordingly." / "Our small box fits perfectly in J&T medium pouch."
 *
 * Track Note is a Business/Automated feature; pepbabe (pro) also needs the grant:
 *   npx tsx --env-file=.env scripts/grant-feature.ts pepbabe storefront.track_note on
 *
 * Only branding.config.trackNote changes. Dry run by default, --apply writes.
 *   npx tsx --env-file=.env scripts/configure-pepbabe-track-note.ts --apply
 *
 * Direct DB write: the storefront serves cached branding until an admin Save
 * (or locally: stop dev, rm -rf .next/cache/fetch-cache, restart).
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";
import { normalizeTrackNote } from "../src/lib/storefront/track-note";

const SLUG = "pepbabe";
const APPLY = process.argv.includes("--apply");

const TRACK_NOTE = normalizeTrackNote({
  enabled: true,
  eyebrow: "Shipping schedule",
  heading: "PH Nationwide Delivery",
  intro: "Kindly plan your orders accordingly.",
  title: "J&T Express",
  subtitle: "",
  schedule: [
    { icon: "check", text: "Tuesday, Thursday and Saturday" },
    { icon: "clock", text: "Cut-off 12pm" },
    { icon: "box", text: "Pick up 4–5pm" },
    { icon: "x", text: "No pick up on Sundays" },
  ],
  footnote: "Our small box fits perfectly in J&T medium pouch.",
  rows: [
    { region: "Luzon", estimate: "₱120" },
    { region: "Visayas", estimate: "₱150" },
    { region: "Mindanao", estimate: "₱200" },
  ],
});

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG } });
  if (!tenant) throw new Error(`tenant ${SLUG} not found`);
  const branding = await prisma.branding.findUnique({ where: { tenantId: tenant.id } });
  if (!branding) throw new Error(`${SLUG} has no branding row`);

  const config = (branding.config ?? {}) as Record<string, unknown>;
  console.log(`${APPLY ? "APPLY" : "DRY RUN"} · ${tenant.name}`);
  console.log("current trackNote:", JSON.stringify(config.trackNote ?? null));
  console.log("new trackNote:", JSON.stringify(TRACK_NOTE, null, 2));
  if (!APPLY) return console.log("\nDry run only. Re-run with --apply to write.");

  await prisma.branding.update({
    where: { tenantId: tenant.id },
    data: { config: { ...config, trackNote: TRACK_NOTE } as Prisma.InputJsonValue },
  });
  console.log("\nSaved. Press Save in the store admin (or clear the local fetch cache) to see it.");
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
