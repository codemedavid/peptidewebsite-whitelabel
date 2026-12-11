"use server";

// Raffle promo: store-admin actions (settings, entries, the winner draw) and
// the shopper's "my entries" read. Every action re-checks
// FEATURES.STORE_RAFFLE server-side; the tenant comes from the request host
// and the shopper from the httpOnly session, never from input. Rules live in
// lib/storefront/raffle(.ts, -draw.ts).

import { randomInt, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";

import { getTenantIdOrNull, getTenantSlug } from "@/lib/tenant/headers";
import { withTenant } from "@/lib/db/tenant-client";
import { getSignedInCustomer } from "@/lib/auth/customer-session";
import { requireStaffPermission } from "@/lib/auth/staff-guard";
import { updateBrandingConfig } from "@/lib/tenant/branding-config-write";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { getTenantContext } from "@/lib/tenant/context";
import { hasFeature } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { ACTIVE_ORDERS_WHERE } from "@/lib/orders/trash";
import { normalizeRafflePromo, raffleProblem, raffleSlotsLeft, type RafflePromo } from "@/lib/storefront/raffle";
import { countRaffleEntriesTaken } from "@/lib/storefront/raffle-server";
import {
  buildRaffleEntries,
  normalizeRaffleDraws,
  pickWinner,
  raffleEntriesCsv,
  raffleTotals,
  type RaffleDraw,
  type RaffleEntry,
  type RaffleOrderRow,
  type RaffleTotals,
} from "@/lib/storefront/raffle-draw";

type Fail = { error: string };
const NOT_ADMIN = "Not signed in to the store admin.";
const MAX_ENTRY_ROWS = 20_000;

async function adminTenant(): Promise<string | null> {
  const ctx = await requireStaffPermission("raffle");
  if (!ctx) return null;
  return (await hasFeature(ctx.tenantId, FEATURES.STORE_RAFFLE)) ? ctx.tenantId : null;
}

async function readRaffle(tenantId: string): Promise<{ promo: RafflePromo; draws: RaffleDraw[] }> {
  const { branding } = await getTenantContext(tenantId);
  const config = (branding?.config ?? {}) as Record<string, unknown>;
  return { promo: normalizeRafflePromo(config.raffle), draws: normalizeRaffleDraws(config.raffleDraws) };
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Every order carrying a raffle stamp, as plain rows for the pure rules. */
async function raffleOrderRows(tenantId: string): Promise<RaffleOrderRow[]> {
  const rows = await withTenant(tenantId, (db) =>
    db.storefrontOrder.findMany({
      where: { ...ACTIVE_ORDERS_WHERE, raffle: { not: Prisma.AnyNull } },
      select: { id: true, orderNumber: true, status: true, placedAt: true, customer: true, raffle: true },
      orderBy: { placedAt: "asc" },
      take: MAX_ENTRY_ROWS,
    }),
  );
  return rows.map((r) => {
    const c = (r.customer ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      orderNumber: r.orderNumber,
      status: r.status,
      createdAt: r.placedAt.toISOString(),
      customerName: text(c.name),
      phone: text(c.phone),
      email: text(c.email),
      raffle: r.raffle,
    };
  });
}

// ── Store admin ──────────────────────────────────────────────────────────────

export type RaffleAdminData = {
  promo: RafflePromo;
  entries: RaffleEntry[];
  totals: RaffleTotals;
  draws: RaffleDraw[];
};

export async function getRaffleAdminAction(): Promise<{ ok: true; data: RaffleAdminData } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  try {
    const { promo, draws } = await readRaffle(tenantId);
    const entries = promo.id ? buildRaffleEntries(await raffleOrderRows(tenantId), promo.id) : [];
    return {
      ok: true,
      data: {
        promo,
        entries,
        totals: raffleTotals(entries),
        draws: draws.filter((d) => d.raffleId === promo.id),
      },
    };
  } catch (e) {
    console.error("[raffle] admin read failed", e);
    return { error: "Couldn't load the raffle. Please try again." };
  }
}

/**
 * Save the raffle settings. A raffle switched on for the first time gets its
 * id here; `startNew` mints a fresh id so a second raffle never inherits the
 * first one's entries or winners.
 */
export async function saveRaffleAction(
  input: unknown,
  opts: { startNew?: boolean } = {},
): Promise<{ ok: true; promo: RafflePromo } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  const draft = normalizeRafflePromo(input);
  const problem = raffleProblem(draft);
  if (problem) return { error: problem };
  try {
    const out: { saved: RafflePromo } = { saved: draft };
    await updateBrandingConfig(tenantId, (current) => {
      const prev = normalizeRafflePromo(current.raffle);
      const fresh = opts.startNew === true || !prev.id;
      const id = fresh ? (draft.enabled ? randomUUID().replace(/-/g, "").slice(0, 12) : "") : prev.id;
      out.saved = { ...draft, id };
      return { ...current, raffle: out.saved };
    });
    revalidateTenant(tenantId, await getTenantSlug());
    return { ok: true, promo: out.saved };
  } catch (e) {
    console.error("[raffle] save failed", e);
    return { error: "Couldn't save the raffle. Please try again." };
  }
}

/**
 * Draw a winner for one prize: a uniformly random COUNTED ticket (crypto
 * randomness), skipping orders that already won in this raffle. The result is
 * appended to branding.config.raffleDraws inside the row-locked config write,
 * so two quick clicks can't both pick the same earlier-winner pool unseen.
 */
export async function drawRaffleWinnerAction(
  prizeId: unknown,
): Promise<{ ok: true; draw: RaffleDraw } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  try {
    const { promo } = await readRaffle(tenantId);
    const prize = promo.prizes.find((p) => p.id === prizeId);
    if (!promo.id || !prize) return { error: "Pick a prize to draw." };
    const entries = buildRaffleEntries(await raffleOrderRows(tenantId), promo.id);
    const out: { draw: RaffleDraw | null } = { draw: null };
    await updateBrandingConfig(tenantId, (current) => {
      const draws = normalizeRaffleDraws(current.raffleDraws);
      const won = draws.filter((d) => d.raffleId === promo.id).map((d) => d.orderId);
      const pick = pickWinner(entries, randomInt, won);
      if (!pick) return null;
      const next: RaffleDraw = {
        id: randomUUID(),
        at: new Date().toISOString(),
        raffleId: promo.id,
        prizeId: prize.id,
        prizeName: prize.name,
        orderId: pick.entry.orderId,
        orderNumber: pick.entry.orderNumber,
        winnerName: pick.entry.customerName,
        ticketNo: pick.ticketNo,
        totalTickets: pick.totalTickets,
      };
      out.draw = next;
      return { ...current, raffleDraws: [...draws, next] };
    });
    if (!out.draw) return { error: "No confirmed tickets left to draw from. Confirm orders first." };
    return { ok: true, draw: out.draw };
  } catch (e) {
    console.error("[raffle] draw failed", e);
    return { error: "Couldn't draw a winner. Please try again." };
  }
}

export async function exportRaffleEntriesAction(): Promise<{ ok: true; csv: string } | Fail> {
  const tenantId = await adminTenant();
  if (!tenantId) return { error: NOT_ADMIN };
  try {
    const { promo } = await readRaffle(tenantId);
    const entries = promo.id ? buildRaffleEntries(await raffleOrderRows(tenantId), promo.id) : [];
    return { ok: true, csv: raffleEntriesCsv(entries) };
  } catch (e) {
    console.error("[raffle] export failed", e);
    return { error: "Couldn't export the entries. Please try again." };
  }
}

// ── Shopper ──────────────────────────────────────────────────────────────────

export type MyRaffleTickets = { counted: number; pending: number };

/** The signed-in shopper's tickets in the current raffle (raffle sheet). */
export async function getMyRaffleTicketsAction(): Promise<{ ok: true; tickets: MyRaffleTickets } | Fail> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId || !(await hasFeature(tenantId, FEATURES.STORE_RAFFLE))) {
    return { error: "The raffle isn't available on this store." };
  }
  const me = await getSignedInCustomer(tenantId);
  if (!me) return { error: "Please sign in." };
  try {
    const { promo } = await readRaffle(tenantId);
    const email = me.email.trim().toLowerCase();
    if (!promo.id || !email) return { ok: true, tickets: { counted: 0, pending: 0 } };
    const mine = (await raffleOrderRows(tenantId)).filter((r) => r.email.trim().toLowerCase() === email);
    const totals = raffleTotals(buildRaffleEntries(mine, promo.id));
    return { ok: true, tickets: { counted: totals.counted, pending: totals.pending } };
  } catch (e) {
    console.error("[raffle] my tickets failed", e);
    return { error: "Couldn't load your raffle entries." };
  }
}

export type RaffleAvailability = { total: number; left: number };

/** "N of 250 slots left" for the shopper. Public (no sign-in): only counts,
 *  never who holds them. Null-ish when the raffle has no slot limit. */
export async function getRaffleAvailabilityAction(): Promise<{ ok: true; slots: RaffleAvailability | null } | Fail> {
  const tenantId = await getTenantIdOrNull();
  if (!tenantId || !(await hasFeature(tenantId, FEATURES.STORE_RAFFLE))) {
    return { error: "The raffle isn't available on this store." };
  }
  try {
    const { promo } = await readRaffle(tenantId);
    if (!promo.enabled || !promo.id || promo.totalSlots <= 0) return { ok: true, slots: null };
    const left = raffleSlotsLeft(promo, await countRaffleEntriesTaken(tenantId, promo.id)) ?? 0;
    return { ok: true, slots: { total: promo.totalSlots, left } };
  } catch (e) {
    console.error("[raffle] availability failed", e);
    return { error: "Couldn't load the raffle slots." };
  }
}
