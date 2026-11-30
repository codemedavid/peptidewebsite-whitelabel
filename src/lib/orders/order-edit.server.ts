import "server-only";

// Admin edits to a customer's order — the ONE server engine behind both doors:
// the website (editStorefrontOrderAction) and the app (/api/mobile/v1/orders/:id/edit).
// Like apply-status.ts it is ACTOR-AGNOSTIC: the caller authorizes (Orders
// staff permission) and passes who is acting.
//
// Lines are edited one of three ways (lib/orders/order-edit.ts, OrderEditMode):
//   free     — applyOrderEdit here, in one transaction with the stock move;
//   groupbuy — a round run on Bunuan/Ligwak stages: delegated to the round's own
//              editor (round lock, kit counts, audit), catalog price only;
//   locked   — Ligwak re-totaled it; contact + address still save.
// Stock moves only when the order's stock is currently deducted (confirmed and
// not since cancelled) and it isn't an imported legacy order — the same rule a
// status change follows.

import type { Prisma } from "@prisma/client";
import { withTenant } from "@/lib/db/tenant-client";
import { ACTIVE_ORDERS_WHERE } from "@/lib/orders/trash";
import { revalidateOrders } from "@/lib/orders/order-cache";
import { applyOrderStockMove } from "@/lib/orders/stock-move-tx";
import { dbOrderToStorefront, normalizeStatusHistory, type DbOrderRow } from "@/lib/orders/db-mapping";
import { stockCurrentlyDeducted } from "@/lib/storefront/order-status";
import { resolveGroupBuyCaps } from "@/lib/storefront/group-buy-server";
import { loadCatalogRows } from "@/lib/storefront/storefront-brand";
import { dbProductToStorefront, type DbProductRow } from "@/lib/storefront/product-mapping";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { editOrderLines } from "@/modules/bunuan/server";
import type { Order, Product } from "@/storefront/types";
import {
  applyOrderEdit,
  lineListChanged,
  linesLockedReason,
  parseOrderEdit,
  type OrderEditInput,
  type OrderEditLine,
  type OrderEditMode,
} from "./order-edit";

export type SaveOrderEditResult =
  | { ok: true; order: Order; updatedAt: string; customerAccountId: string | null }
  | { ok: false; error: string; conflict?: boolean };

export type OrderEditModeInfo = { mode: OrderEditMode; reason: string | null };

const CONFLICT = "This order changed since you opened it. Reload and try again.";

type OrderRow = DbOrderRow & { updatedAt: Date; customerAccountId: string | null };

/** How this order's lines may change (contact + address always can). */
export async function resolveOrderEditMode(
  tenantId: string,
  order: Pick<Order, "adjustedTotal" | "groupBuyId">,
): Promise<OrderEditModeInfo> {
  const locked = linesLockedReason(order);
  if (locked) return { mode: "locked", reason: locked };
  if (order.groupBuyId) {
    const caps = await resolveGroupBuyCaps(tenantId);
    if (caps.enabled && (caps.bunuan || caps.ligwak)) {
      return { mode: "groupbuy", reason: "Group-buy round items use the round's prices." };
    }
  }
  return { mode: "free", reason: null };
}

/** The tenant's live catalog (non-archived, cached) as storefront products. */
export async function loadEditCatalog(tenantId: string): Promise<Product[]> {
  const rows = await loadCatalogRows(tenantId);
  return rows.map((r) => dbProductToStorefront(r as DbProductRow, ""));
}

const ROUND_PRICE = "Prices on a group-buy round order follow the round.";

/** Round-engine lines: no price overrides (the round's prices are the rule). */
function roundLines(order: Order, lines: readonly OrderEditLine[]): OrderEditLine[] | string {
  const out: OrderEditLine[] = [];
  for (const l of lines) {
    if (l.index !== undefined) {
      const item = order.items[l.index];
      if (item && l.price !== undefined && l.price !== item.price) return ROUND_PRICE;
      out.push({ index: l.index, qty: l.qty });
      continue;
    }
    if (l.price !== undefined) return ROUND_PRICE;
    out.push({ productId: l.productId, ...(l.variation ? { variation: l.variation } : {}), qty: l.qty });
  }
  return out;
}

async function saveRoundLines(
  tenantId: string,
  actor: string,
  order: Order,
  lines: readonly OrderEditLine[],
  updatedAt: string,
): Promise<{ ok: true; updatedAt: string } | { ok: false; error: string; conflict?: boolean }> {
  const mapped = roundLines(order, lines);
  if (typeof mapped === "string") return { ok: false, error: mapped };
  const caps = await resolveGroupBuyCaps(tenantId);
  const res = await editOrderLines(
    { tenantId, actor, caps: { bunuan: caps.bunuan, ligwak: caps.ligwak }, productAssignment: caps.productAssignment },
    { orderId: order.id, lines: mapped, expectedUpdatedAt: updatedAt },
  );
  // Bunuan also answers "conflict" for a round that is locked (payment time,
  // Ligwak lock) — only a stale version is a real concurrency conflict.
  if (!res.ok) return { ok: false, error: res.message, conflict: res.code === "conflict" && /changed since/i.test(res.message) };
  return { ok: true, updatedAt: res.updatedAt };
}

type TxOutcome =
  | { kind: "ok"; row: OrderRow; moved: boolean }
  | { kind: "error"; error: string; conflict?: boolean };

/** Free-mode lines + contact + address, written with the stock move in ONE transaction. */
async function writeEdit(
  tenantId: string,
  orderId: string,
  input: OrderEditInput,
  catalog: readonly Product[],
  expected: string | null,
): Promise<TxOutcome> {
  return withTenant(tenantId, async (db): Promise<TxOutcome> => {
    const row = await db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id: orderId } });
    if (!row) return { kind: "error", error: "Order not found." };
    if (expected && row.updatedAt.toISOString() !== expected) return { kind: "error", error: CONFLICT, conflict: true };
    const now = new Date();
    const edit = applyOrderEdit(dbOrderToStorefront(row as DbOrderRow), input, catalog, now.toISOString());
    if (!edit.ok) return { kind: "error", error: edit.error };
    const { linesChanged, detailsChanged, restock, deduct, order: next } = edit.result;
    if (!linesChanged && !detailsChanged) return { kind: "ok", row: row as OrderRow, moved: false };

    const data: Prisma.StorefrontOrderUpdateManyMutationInput = {
      ...(linesChanged ? { items: next.items as unknown as Prisma.InputJsonValue, storeEditedAt: now } : {}),
      ...(detailsChanged
        ? {
            customer: next.customer as unknown as Prisma.InputJsonValue,
            shipping: next.shipping as unknown as Prisma.InputJsonValue,
          }
        : {}),
    };
    // updatedAt in the WHERE: the check and the write are one statement.
    const written = await db.storefrontOrder.updateMany({
      where: { ...ACTIVE_ORDERS_WHERE, id: orderId, updatedAt: row.updatedAt },
      data,
    });
    if (written.count === 0) return { kind: "error", error: CONFLICT, conflict: true };

    const moves = linesChanged && !row.imported && stockCurrentlyDeducted(normalizeStatusHistory(row.statusHistory));
    if (moves && restock.length) await applyOrderStockMove(db, restock, "restock");
    if (moves && deduct.length) await applyOrderStockMove(db, deduct, "deduct");
    const fresh = await db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id: orderId } });
    if (!fresh) return { kind: "error", error: "Order not found." };
    return { kind: "ok", row: fresh as OrderRow, moved: moves && restock.length + deduct.length > 0 };
  });
}

async function readOrder(tenantId: string, orderId: string): Promise<OrderRow | null> {
  const row = await withTenant(tenantId, (db) =>
    db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id: orderId } }),
  );
  return row as OrderRow | null;
}

/**
 * Save an admin's edit to one order. `expectedUpdatedAt` (the version the
 * editor loaded) makes a stale editor fail with `conflict` instead of
 * overwriting someone else's change.
 */
export async function saveOrderEdit(
  tenantId: string,
  orderId: string,
  raw: unknown,
  opts: { expectedUpdatedAt?: string | null; actor: string; slug: string | null },
): Promise<SaveOrderEditResult> {
  const parsed = parseOrderEdit(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const row = await readOrder(tenantId, orderId);
  if (!row) return { ok: false, error: "Order not found." };
  let expected = opts.expectedUpdatedAt || null;
  if (expected && row.updatedAt.toISOString() !== expected) return { ok: false, error: CONFLICT, conflict: true };

  const order = dbOrderToStorefront(row);
  const { mode } = await resolveOrderEditMode(tenantId, order);
  const catalog = await loadEditCatalog(tenantId);
  let input = parsed.input;

  // Set once the round engine has committed the lines: a later failure must
  // say so, or the admin would think nothing was saved.
  let roundLinesSaved = false;
  if (input.lines && mode === "groupbuy") {
    // The round engine prices with the round's own scope, so only the diff is
    // checked here — pricing is entirely the engine's.
    if (lineListChanged(order.items, input.lines)) {
      const saved = await saveRoundLines(tenantId, opts.actor, order, input.lines, row.updatedAt.toISOString());
      if (!saved.ok) return saved;
      expected = saved.updatedAt;
      roundLinesSaved = true;
    }
    const { lines: _done, ...rest } = input; // eslint-disable-line @typescript-eslint/no-unused-vars
    input = rest;
  }

  const out = input.lines || input.customer || input.shipping ? await writeEdit(tenantId, orderId, input, catalog, expected) : null;
  if (out?.kind === "error") {
    if (!roundLinesSaved) return { ok: false, error: out.error, conflict: out.conflict };
    revalidateOrders(tenantId);
    return { ok: false, error: `The items were saved, but the customer details weren't: ${out.error} Reopen the order to finish.` };
  }

  revalidateOrders(tenantId);
  if (out?.moved) revalidateTenant(tenantId, opts.slug);
  const finalRow = out?.kind === "ok" ? out.row : await readOrder(tenantId, orderId);
  if (!finalRow) return { ok: false, error: "Order not found." };
  return {
    ok: true,
    order: dbOrderToStorefront(finalRow),
    updatedAt: finalRow.updatedAt.toISOString(),
    customerAccountId: finalRow.customerAccountId ?? null,
  };
}
