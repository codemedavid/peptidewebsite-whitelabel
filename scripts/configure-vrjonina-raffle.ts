/**
 * Turn on VR Jonina's "Brand-new HIFU" raffle (the setup the owner approved on
 * 2026-12-11): 1 free entry per ₱5,499 spent in one order, extra slots ₱350
 * each (also sold on their own, no products needed), 250 slots in total,
 * running from now until 1 Feb 2027 11:59 PM (Manila). Rules stay blank so the
 * defaults show (refund if not all slots fill, more slots on demand, contact
 * by email + number after the draw).
 *
 * The 7 prize photos are uploaded to the tenant's own ImageKit folder. The
 * write touches ONLY branding.config.raffle, under the same row lock the
 * admin Save uses, and keeps an existing raffle id so entries never detach.
 * It refuses to overwrite a raffle that is already ON unless --force.
 *
 * SAFE BY DEFAULT — dry run unless `--apply` is passed:
 *   npx tsx scripts/configure-vrjonina-raffle.ts            # validate only
 *   npx tsx scripts/configure-vrjonina-raffle.ts --apply    # upload + DB write
 *
 * Afterwards the storefront still serves the cached config (up to 6 h): bust
 * it by pressing Save in store admin → Raffle (calls revalidateTenant).
 */

import "dotenv/config";

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { Prisma } from "@prisma/client";

import { prisma } from "../src/lib/db/prisma";
import { uploadTenantMedia } from "../src/lib/imagekit/server";
import { normalizeRafflePromo, raffleProblem, raffleRules, type RafflePromo } from "../src/lib/storefront/raffle";

const SLUG = "vrjonina";
const DOWNLOADS = path.join(os.homedir(), "Downloads");
const MAIN_PHOTO = path.join(DOWNLOADS, "B03671D3-7A74-43C0-A0F9-451A09E9A988.PNG");
const EXTRA_DIR = path.join(DOWNLOADS, "raffle-hifu-photos");
const EXTRA_PHOTOS = [
  "hifu-1-machine.png",
  "hifu-2-touchscreen.png",
  "hifu-3-cartridges.png",
  "hifu-4-design.png",
  "hifu-5-lifting.png",
  "hifu-6-advantages.png",
].map((f) => path.join(EXTRA_DIR, f));

/** 1 Feb 2027, 11:59 PM Manila (UTC+8). */
const ENDS_AT = new Date("2027-02-01T23:59:00+08:00").toISOString();

const argv = process.argv.slice(2);
const APPLY = argv.includes("--apply");
const FORCE = argv.includes("--force");

function draftWith(image: string, images: string[]): RafflePromo {
  const now = new Date();
  now.setSeconds(0, 0);
  return normalizeRafflePromo({
    enabled: true,
    title: "Holiday Raffle",
    startsAt: now.toISOString(),
    endsAt: ENDS_AT,
    prizes: [{ id: "p1", name: "Brand-new HIFU", image, images }],
    ticketEvery: 5499,
    slotPrice: 350,
    slotSales: "standalone",
    totalSlots: 250,
    mechanics: "",
    permitNo: "",
    showBubble: true,
    rules: "",
  });
}

async function upload(tenantId: string, file: string): Promise<string> {
  const res = await uploadTenantMedia({
    tenantId,
    file: fs.readFileSync(file),
    fileName: `raffle-${path.basename(file).toLowerCase()}`,
    tags: ["raffle"],
  });
  if (!res.url) throw new Error(`ImageKit returned no URL for ${file}`);
  return res.url;
}

/**
 * --sync-rules: copy today's DEFAULT rules into the live raffle's own `rules`
 * text, so a wording change (e.g. "free slots are not refunded") shows without
 * waiting for a deploy. Touches only raffle.rules; dry run unless --apply.
 */
async function syncRules(tenantId: string): Promise<void> {
  const out = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ config: unknown }>>`
      SELECT "config" FROM "branding" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
    const current = (rows[0]?.config ?? {}) as Record<string, unknown>;
    const raffle = normalizeRafflePromo(current.raffle);
    if (!raffle.enabled || !raffle.id) throw new Error("No raffle is on — nothing to update.");
    const rules = raffleRules({ ...raffle, rules: "" }).join("\n");
    if (APPLY) {
      const config = { ...current, raffle: { ...raffle, rules } } as Prisma.InputJsonValue;
      await tx.branding.update({ where: { tenantId }, data: { config } });
    }
    return { id: raffle.id, rules };
  });
  console.log(`${APPLY ? "APPLIED" : "DRY RUN"} rules for raffle ${out.id}:\n  - ${out.rules.split("\n").join("\n  - ")}`);
}

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: SLUG }, select: { id: true } });
  if (!tenant) throw new Error(`No tenant "${SLUG}"`);
  if (argv.includes("--sync-rules")) return syncRules(tenant.id);

  const missing = [MAIN_PHOTO, ...EXTRA_PHOTOS].filter((f) => !fs.existsSync(f));
  if (missing.length) throw new Error(`Missing photos:\n  ${missing.join("\n  ")}`);

  const branding = await prisma.branding.findUnique({ where: { tenantId: tenant.id }, select: { config: true } });
  const prev = normalizeRafflePromo((branding?.config as Record<string, unknown> | null)?.raffle);
  if (prev.enabled && !FORCE) {
    throw new Error(`A raffle is already ON ("${prev.title}", id ${prev.id}). Re-run with --force to replace its settings.`);
  }

  // Validate the exact shape with placeholder URLs before uploading anything.
  const placeholder = "https://ik.imagekit.io/placeholder/x.png";
  const check = draftWith(placeholder, EXTRA_PHOTOS.map((_, i) => `${placeholder}?${i}`));
  const problem = raffleProblem(check);
  if (problem) throw new Error(`Raffle would be rejected: ${problem}`);
  if ((check.prizes[0]?.images ?? []).length !== EXTRA_PHOTOS.length) throw new Error("Extra photos were dropped by normalize");

  console.log(`${APPLY ? "APPLY" : "DRY RUN"} — ${SLUG}`);
  console.log(`  ${check.title}: ${check.prizes[0]?.name}, ${check.startsAt} → ${check.endsAt}`);
  console.log(`  1 entry per ₱${check.ticketEvery}, slot ₱${check.slotPrice} (${check.slotSales}), ${check.totalSlots} slots`);
  console.log(`  photos: 1 main + ${EXTRA_PHOTOS.length} extra`);
  console.log(`  rules shown:\n    - ${raffleRules(check).join("\n    - ")}`);
  if (!APPLY) {
    console.log("\nNothing uploaded or written. Re-run with --apply.");
    return;
  }

  const image = await upload(tenant.id, MAIN_PHOTO);
  const images: string[] = [];
  for (const f of EXTRA_PHOTOS) images.push(await upload(tenant.id, f));
  console.log(`  uploaded ${1 + images.length} photos`);

  const draft = draftWith(image, images);
  const saved = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ config: unknown }>>`
      SELECT "config" FROM "branding" WHERE "tenantId" = ${tenant.id} FOR UPDATE`;
    const current = (rows[0]?.config ?? {}) as Record<string, unknown>;
    const before = normalizeRafflePromo(current.raffle);
    const id = before.id || randomUUID().replace(/-/g, "").slice(0, 12);
    const raffle = { ...draft, id };
    const config = { ...current, raffle } as Prisma.InputJsonValue;
    await tx.branding.upsert({
      where: { tenantId: tenant.id },
      update: { config },
      create: { tenantId: tenant.id, config },
    });
    return raffle;
  });

  console.log(`  saved raffle id ${saved.id}`);
  console.log("\nNEXT: the live store serves cached branding for up to 6 h.");
  console.log("Open store admin → Raffle and press Save (no changes needed) to show it now.");
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
