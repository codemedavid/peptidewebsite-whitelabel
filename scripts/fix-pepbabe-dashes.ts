/**
 * Pepbabe copy clean-up (owner request 2026-12-03: "remove all unnecessary -").
 *
 * Drops separator dashes from the store's text while keeping the ones that are
 * part of a name or a value:
 *   names     "AOD-9604 5mg (AOD 5mg) - Complete Set" → "AOD-9604 5mg (AOD 5mg) Complete Set"
 *   ranges    "2.5mg - 15mg weekly"                   → "2.5mg to 15mg weekly"
 *   clauses   "nausea initially - eat smaller meals"  → "nausea initially, eat smaller meals"
 *   bullets   "- Quezon City"                         → "Quezon City"
 *   labels    "Size - xxs to m"                       → "Size: xxs to m"
 * Kept: AOD-9604, GHK-Cu, GLP-1, -20°C, 2-8°C, 4–5pm, Cut-off, Same-day.
 *
 * Imported order history is NOT touched: those lines record what was bought.
 * Dry run by default; --apply writes. Revalidate the branding cache afterwards.
 *
 *   npx tsx --env-file=.env scripts/fix-pepbabe-dashes.ts --apply
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";

const SLUG = "pepbabe";
const APPLY = process.argv.includes("--apply");

const DASH = "[-–—]";
const RANGE = new RegExp(`(\\d[\\d.]*\\s*(?:mg|mcg|ml|iu|units?|g)?)\\s+${DASH}\\s+(?=\\d)`, "gi");
const LEADING_BULLET = new RegExp(`^(\\s*)${DASH}\\s+`, "gm");
const LABEL = new RegExp(`\\b(Size)\\s+${DASH}\\s+`, "g");
const SEPARATOR = new RegExp(`\\s+${DASH}\\s+`, "g");

function tidy(s: string): string {
  return s.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "").trim();
}

/** A product, protocol or zone name: the separator becomes a space. */
export function cleanName(s: string): string {
  return tidy(s.replace(RANGE, "$1 to ").replace(SEPARATOR, " "));
}

/** Sentences and answers: bullets go, ranges read "to", clauses take a comma. */
export function cleanProse(s: string): string {
  return tidy(
    s.replace(LEADING_BULLET, "$1").replace(LABEL, "$1: ").replace(RANGE, "$1 to ").replace(SEPARATOR, ", "),
  );
}

type Json = Record<string, unknown>;
type Change = { where: string; from: string; to: string };

function track(changes: Change[], where: string, from: string, to: string): string {
  if (from !== to) changes.push({ where, from, to });
  return to;
}

function cleanConfig(config: Json, changes: Change[]): Json {
  const faqGroups = (config.faqGroups as Json[] | undefined)?.map((g, gi) => ({
    ...g,
    items: (g.items as Json[]).map((it, ii) => ({
      ...it,
      a: track(changes, `faq[${gi}][${ii}]`, String(it.a), cleanProse(String(it.a))),
    })),
  }));
  const protocols = (config.protocols as Json[] | undefined)?.map((p, i) => ({
    ...p,
    name: track(changes, `protocol[${i}].name`, String(p.name), cleanName(String(p.name))),
    dosage: track(changes, `protocol[${i}].dosage`, String(p.dosage), cleanProse(String(p.dosage))),
    notes: (p.notes as string[]).map((n, ni) => track(changes, `protocol[${i}].note[${ni}]`, n, cleanProse(n))),
  }));
  const shippingLocations = (config.shippingLocations as Json[] | undefined)?.map((l, i) => ({
    ...l,
    name: track(changes, `shipping[${i}]`, String(l.name), String(l.name).replace(SEPARATOR, " & ")),
  }));
  return {
    ...config,
    ...(faqGroups ? { faqGroups } : {}),
    ...(protocols ? { protocols } : {}),
    ...(shippingLocations ? { shippingLocations } : {}),
    heroChipLabel: track(changes, "heroChipLabel", String(config.heroChipLabel), "Peptide Power, Babe Energy"),
    footerBlurb: track(changes, "footerBlurb", String(config.footerBlurb), "Peptide power, babe energy."),
  };
}

async function main() {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: SLUG }, select: { id: true } });
  const branding = await prisma.branding.findUniqueOrThrow({ where: { tenantId: tenant.id } });
  const changes: Change[] = [];
  const config = cleanConfig((branding.config ?? {}) as Json, changes);

  const products = await prisma.product.findMany({
    where: { tenantId: tenant.id },
    select: { id: true, name: true, description: true },
  });
  const productWrites = products
    .map((p) => ({
      id: p.id,
      name: track(changes, `product "${p.name}"`, p.name, cleanName(p.name)),
      description: p.description == null ? null : track(changes, `desc "${p.name}"`, p.description, cleanProse(p.description)),
    }))
    .filter((w, i) => w.name !== products[i].name || w.description !== products[i].description);

  console.log(`\n▶ ${SLUG} dashes — ${APPLY ? "APPLY" : "DRY RUN"} — ${changes.length} change(s)\n`);
  const seen = new Set<string>();
  for (const c of changes) {
    const key = `${c.from}→${c.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`  ${c.where}\n    - ${JSON.stringify(c.from).slice(0, 110)}\n    + ${JSON.stringify(c.to).slice(0, 110)}`);
  }
  if (!APPLY) {
    console.log("\n  DRY RUN — nothing written. Re-run with --apply.\n");
    return;
  }
  await prisma.branding.update({ where: { tenantId: tenant.id }, data: { config: config as Prisma.InputJsonValue } });
  for (const w of productWrites) {
    await prisma.product.update({ where: { id: w.id }, data: { name: w.name, description: w.description } });
  }
  console.log(`\n  ✓ branding + ${productWrites.length} product(s) written. Revalidate the branding cache.\n`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
