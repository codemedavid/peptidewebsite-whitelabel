/**
 * Give The Peppy Lab its own order message (the sectioned format the owner sent
 * on 2026-12-15). Writes ONLY branding.config.orderMessage, under the same row
 * lock the admin Save uses, and refuses to replace a message someone has already
 * edited unless --force.
 *
 *   npx tsx scripts/configure-peppylab-order-message.ts            # preview only
 *   npx tsx scripts/configure-peppylab-order-message.ts --apply    # DB write
 *
 * Edit it afterwards in super admin → The Peppy Lab → Settings → Order message.
 */

import "dotenv/config";

import type { Prisma } from "@prisma/client";

import { prisma } from "../src/lib/db/prisma";
import { normalizeContactChannels } from "../src/lib/storefront/contact-channels";
import {
  previewOrderMessage,
  readSampleStore,
  sampleShippingOptions,
} from "../src/lib/storefront/order-message-sample";
import {
  DETAILED_ORDER_MESSAGE,
  hasCustomOrderMessage,
  normalizeOrderMessage,
} from "../src/lib/storefront/order-message-template";

const SLUG = "thepeppylab";
const APPLY = process.argv.includes("--apply");
const FORCE = process.argv.includes("--force");

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { slug: SLUG },
    select: { id: true, name: true },
  });
  if (!tenant) throw new Error(`No tenant "${SLUG}"`);
  const orderMessage = normalizeOrderMessage(DETAILED_ORDER_MESSAGE);

  const saved = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ config: unknown }>>`
      SELECT "config" FROM "branding" WHERE "tenantId" = ${tenant.id} FOR UPDATE`;
    if (!rows[0]) throw new Error("The store has no branding row.");
    const current = (rows[0].config ?? {}) as Record<string, unknown>;
    if (hasCustomOrderMessage(normalizeOrderMessage(current.orderMessage)) && !FORCE) {
      throw new Error("This store already has its own order message. Re-run with --force to replace it.");
    }
    const config: Record<string, unknown> = { ...current, orderMessage };
    if (APPLY) {
      await tx.branding.update({
        where: { tenantId: tenant.id },
        data: { config: config as Prisma.InputJsonValue },
      });
    }
    return config;
  });

  const store = readSampleStore(saved);
  const channel = normalizeContactChannels(saved.contactChannels).find((c) => c.enabled && c.destination);
  for (const shipping of sampleShippingOptions(store)) {
    console.log(`\n===== sample (${shipping}) =====`);
    console.log(
      previewOrderMessage(orderMessage, store, {
        storeName: String(saved.name || tenant.name),
        orderNumber: "TPL-1993",
        channel,
        shipping,
      }),
    );
  }
  console.log(`\n${APPLY ? "APPLIED" : "DRY RUN, nothing written"} for ${SLUG}`);
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
