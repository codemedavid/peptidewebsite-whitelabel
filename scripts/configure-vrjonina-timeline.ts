/**
 * VR Jonina's shipping timeline (hero + Track Order page), from the owner's
 * rule on 2026-12-15: ships out every day, 3:30 PM cut-off, Luzon 1-3 days.
 * A standing schedule, so no step is marked "Now" (currentStep -1).
 *
 * Writes ONLY branding.config.timeline, under a row lock. Dry run unless --apply:
 *   npx tsx --env-file=.env scripts/configure-vrjonina-timeline.ts [--apply]
 *
 * The live store serves cached branding until a store-admin Save (or a prod MCP
 * config write) revalidates it.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/db/prisma";
import { normalizeTimeline } from "../src/lib/storefront/timeline";

const SLUG = "vrjonina";
const APPLY = process.argv.includes("--apply");

const TIMELINE = normalizeTimeline({
  enabled: true,
  title: "We ship out every day",
  placement: "both",
  currentStep: -1,
  steps: [
    { title: "Place your order", date: "Cut-off: 3:30 PM daily", note: "Order before 3:30 PM and it ships out the same day." },
    { title: "Shipped out", date: "Same day, or next day if after 3:30 PM", note: "Orders placed after 3:30 PM ship out the next day." },
    { title: "Delivered", date: "Luzon: 1–3 days", note: "" },
  ],
});

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: SLUG }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ config: unknown }>>`
      SELECT "config" FROM "branding" WHERE "tenantId" = ${tenant.id} FOR UPDATE`;
    if (!rows[0]) throw new Error(`No branding row for "${SLUG}"`);
    const current = (rows[0].config ?? {}) as Record<string, unknown>;
    console.log("before:", JSON.stringify(current.timeline ?? null));
    if (!APPLY) return;
    const config = { ...current, timeline: TIMELINE } as Prisma.InputJsonValue;
    await tx.branding.update({ where: { tenantId: tenant.id }, data: { config } });
  });
  console.log(`${APPLY ? "APPLIED" : "DRY RUN"}:`, JSON.stringify(TIMELINE, null, 2));
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
