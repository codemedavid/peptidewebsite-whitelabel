import "server-only";

import { Prisma } from "@prisma/client";
import { withTenant, type TenantTx } from "@/lib/db/tenant-client";
import { applyOrderStatusChange } from "@/lib/orders/apply-status";
import { parseBuyerChannelInput, type BuyerChannel } from "@/lib/orders/buyer-contact";
import { FEATURES } from "@/lib/features/catalog";
import { customerKey } from "@/lib/community/keys";
import { dbOrderToStorefront, type DbOrderRow } from "@/lib/orders/db-mapping";
import { ACTIVE_ORDERS_WHERE, TRASHED_ORDERS_WHERE } from "@/lib/orders/trash";
import { revalidateOrders } from "@/lib/orders/order-cache";
import { isOrderStatus, stockCurrentlyDeducted } from "@/lib/storefront/order-status";
import { editOptions, editPriceScope } from "@/lib/orders/order-edit";
import { loadEditCatalog, resolveOrderEditMode, saveOrderEdit } from "@/lib/orders/order-edit.server";
import { imageUrl } from "@/lib/media/image-url";
import type { Order } from "@/storefront/types";
import { formatMoney } from "@/lib/storefront/currency";
import { normalizeGroupBuyInvoice } from "@/lib/storefront/gb-invoice";
import type {
  OrderDetail,
  OrderEditView,
  OrderListResponse,
  OrderPaymentFilter,
  OrderStatus,
  OrderUpdateRequest,
  WaybillsResponse,
} from "./contract";
import type { MobileContext } from "./auth";
import {
  facetCountsFrom,
  paymentFilterOf,
  queueCountsFrom,
  statusesForFilter,
  toOrderDetail,
  toOrderSummary,
} from "./order-view";
import { folderWhere, loadFolderRounds, parseFolder } from "./order-folder-scope";
import { loadRoundRows, scheduledRoundsOn } from "./order-rounds.server";
import { roundFacets, roundWhere, type RoundCount, type RoundRow } from "./order-rounds";
import { toWaybill, WAYBILL_LIMIT, type WaybillQuery } from "./waybill";

/**
 * Tenant-scoped order reads/writes for the mobile API. Every query runs inside
 * withTenant(ctx.tenantId) — the forTenant() filter plus the RLS GUC — with the
 * tenant taken from the authenticated session, never from the request.
 *
 * Writes go through applyOrderStatusChange, the same engine the web admin and
 * the Telegram bot use, so stock moves, the status journey and the customer's
 * status email can never differ between the three doors.
 */

export const PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;
const MAX_QUERY = 80;
const TO_FULFIL = statusesForFilter("to-fulfil")!;

/** Status x payment counts in ONE grouped query over the folder/round scope:
 *  the status tabs, payment chips and queue badges, each counted under the
 *  other facet's choice (facetCountsFrom). */
async function facetCounts(
  db: TenantTx,
  scope: Prisma.StorefrontOrderWhereInput,
  statuses: readonly OrderStatus[] | null,
  payment: OrderPaymentFilter,
) {
  const groups = await db.storefrontOrder.groupBy({
    by: ["status", "paymentStatus"],
    where: scope,
    _count: { _all: true },
  });
  return facetCountsFrom(
    groups.map((g) => ({ status: g.status, paymentStatus: g.paymentStatus, count: g._count._all })),
    statuses,
    payment,
  );
}

/** "Marked paid", case-insensitive like isPaid (a legacy "PAID" row is paid). */
const PAID_WHERE: Prisma.StorefrontOrderWhereInput = { paymentStatus: { equals: "paid", mode: "insensitive" } };

/** The payment chip as a where-clause; "unpaid" = the web's "Not confirmed". */
function paymentWhere(payment: OrderPaymentFilter): Prisma.StorefrontOrderWhereInput | null {
  if (payment === "paid") return PAID_WHERE;
  if (payment === "unpaid") return { AND: [{ NOT: PAID_WHERE }, { status: { not: "cancelled" } }] };
  return null;
}

/** Both queue badges in one grouped query (see queueCountsFrom). */
export async function queueCounts(db: TenantTx): Promise<{ new: number; toFulfil: number }> {
  const groups = await db.storefrontOrder.groupBy({
    by: ["status"],
    where: { ...ACTIVE_ORDERS_WHERE, status: { in: ["new", ...TO_FULFIL] } },
    _count: { _all: true },
  });
  return queueCountsFrom(groups.map((g) => ({ status: g.status, count: g._count._all })));
}

function currencyOf(ctx: MobileContext): unknown {
  const config = ctx.tenant.branding?.config;
  return config && typeof config === "object" ? (config as Record<string, unknown>).currency : undefined;
}

// ── cursor: "<createdAt ISO>|<id>" base64url ─────────────────────────────────

function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`, "utf8").toString("base64url");
}

function decodeCursor(raw: string | null): { createdAt: Date; id: string } | null {
  if (!raw || raw.length > 200) return null;
  const [iso, id] = Buffer.from(raw, "base64url").toString("utf8").split("|");
  const createdAt = new Date(iso ?? "");
  return id && !Number.isNaN(createdAt.getTime()) ? { createdAt, id } : null;
}

/** Order ids whose number / customer name / email / phone match `q` (case-insensitive). */
async function searchIds(
  db: TenantTx,
  tenantId: string,
  q: string,
): Promise<string[]> {
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM storefront_orders
    WHERE "tenantId" = ${tenantId}
      AND "deletedAt" IS NULL
      AND ("orderNumber" ILIKE ${like}
        OR customer->>'name' ILIKE ${like}
        OR customer->>'email' ILIKE ${like}
        OR customer->>'phone' ILIKE ${like})
    ORDER BY "createdAt" DESC
    LIMIT 500`;
  return rows.map((r) => r.id);
}

export async function listOrders(
  ctx: MobileContext,
  params: URLSearchParams,
): Promise<OrderListResponse> {
  const statuses = statusesForFilter(params.get("filter"));
  const payment = paymentFilterOf(params.get("payment"));
  const q = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);
  const cursor = decodeCursor(params.get("cursor"));
  const limit = Math.min(Math.max(Number(params.get("limit")) || PAGE_SIZE, 1), MAX_PAGE_SIZE);

  const round = roundWhere(params.get("round"));
  const folder = parseFolder(params.get("folder"));
  // loadGroupBuys opens its own transaction, so the rounds are read first.
  const folderRounds = await loadFolderRounds(ctx.tenantId, ctx.slug, folder);

  const result = await withTenant(ctx.tenantId, async (db) => {
    const [ids, inFolder] = await Promise.all([
      q ? searchIds(db, ctx.tenantId, q) : Promise.resolve(null),
      folderWhere(db, folder, folderRounds),
    ]);
    // The folder (web Orders hub) and round scope — what the chips count.
    const scope: Prisma.StorefrontOrderWhereInput = {
      ...ACTIVE_ORDERS_WHERE,
      AND: [inFolder ?? {}, round ?? {}],
    };
    const filters: Prisma.StorefrontOrderWhereInput[] = [
      inFolder ?? {},
      statuses ? { status: { in: statuses } } : {},
      paymentWhere(payment) ?? {},
      ids ? { id: { in: ids } } : {},
    ];
    // The view before the round filter — what the round bar counts.
    const view: Prisma.StorefrontOrderWhereInput = { ...ACTIVE_ORDERS_WHERE, AND: filters };
    const where: Prisma.StorefrontOrderWhereInput = {
      ...ACTIVE_ORDERS_WHERE,
      AND: [
        ...filters,
        round ?? {},
        cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {},
      ],
    };
    const [rows, facets, rounds] = await Promise.all([
      db.storefrontOrder.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
      }),
      facetCounts(db, scope, statuses, payment),
      cursor ? Promise.resolve(null) : roundBar(db, view),
    ]);
    const page = rows.slice(0, limit);
    return {
      orders: page.map((r) => toOrderSummary(dbOrderToStorefront(r as DbOrderRow), currencyOf(ctx))),
      nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
      ...facets,
      rounds,
    };
  });
  const bar = result.rounds;
  return {
    ...result,
    rounds: bar ? roundFacets(bar.counts, bar.rows, await scheduledRoundsOn(ctx.tenantId, bar.rows)) : null,
  };
}

/** Per-round order counts of `view` (null = on-hand) and the rounds behind them. */
async function roundBar(
  db: TenantTx,
  view: Prisma.StorefrontOrderWhereInput,
): Promise<{ counts: RoundCount[]; rows: RoundRow[] }> {
  const groups = await db.storefrontOrder.groupBy({
    by: ["groupBuyId"],
    where: view,
    _count: { _all: true },
    _max: { groupBuyName: true },
  });
  const counts = groups.map((g) => ({ groupBuyId: g.groupBuyId, count: g._count._all, snapshotName: g._max.groupBuyName }));
  const rows = await loadRoundRows(db, counts.flatMap((c) => (c.groupBuyId ? [c.groupBuyId] : [])));
  return { counts, rows };
}

/**
 * The orders to print waybills for: one order, or a round's orders under the
 * current status + search — oldest first (packing order), never cancelled ones
 * (nothing ships). Quantities use the round invoice's unit ("2 vials").
 */
export async function listWaybills(ctx: MobileContext, query: WaybillQuery): Promise<WaybillsResponse> {
  const rows = await withTenant(ctx.tenantId, async (db) => {
    if (query.kind === "one") {
      return db.storefrontOrder.findMany({ where: { ...ACTIVE_ORDERS_WHERE, id: query.id }, take: 1 });
    }
    const statuses = statusesForFilter(query.filter);
    const ids = query.q ? await searchIds(db, ctx.tenantId, query.q) : null;
    return db.storefrontOrder.findMany({
      where: {
        ...ACTIVE_ORDERS_WHERE,
        AND: [{ status: { not: "cancelled" } }, ...(statuses ? [{ status: { in: statuses } }] : [])],
        ...(ids ? { id: { in: ids } } : {}),
        ...(roundWhere(query.round) ?? {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: WAYBILL_LIMIT + 1,
    });
  });
  const config = (ctx.tenant.branding?.config ?? {}) as Record<string, unknown>;
  const unit = normalizeGroupBuyInvoice(config.groupBuyInvoice).unit;
  const money = (n: number) => formatMoney(n, currencyOf(ctx));
  return {
    waybills: rows.slice(0, WAYBILL_LIMIT).map((r) => toWaybill(dbOrderToStorefront(r as DbOrderRow), { money, unit })),
    truncated: rows.length > WAYBILL_LIMIT,
  };
}

function storeNameOf(ctx: MobileContext): string {
  const config = (ctx.tenant.branding?.config ?? {}) as Record<string, unknown>;
  return typeof config.name === "string" && config.name.trim() ? config.name.trim() : ctx.tenant.tenant.name;
}

const REMEMBER_LOOKBACK = 20;

/**
 * This buyer's other recent orders — only fetched when the order has no saved
 * chat, so the screen can pre-fill the one the store used last time. Matched
 * on email (else phone), the same identity customerKeyOf uses.
 */
async function sameBuyerOrders(ctx: MobileContext, order: Order): Promise<Order[]> {
  if (order.customer?.reachedVia) return [];
  const email = (order.customer?.email ?? "").trim();
  const phone = (order.customer?.phone ?? "").trim();
  const match = email
    ? { customer: { path: ["email"], equals: email } }
    : phone
      ? { customer: { path: ["phone"], equals: phone } }
      : null;
  if (!match) return [];
  const rows = await withTenant(ctx.tenantId, (db) =>
    db.storefrontOrder.findMany({
      where: { ...ACTIVE_ORDERS_WHERE, ...match, id: { not: order.id } },
      orderBy: { placedAt: "desc" },
      take: REMEMBER_LOOKBACK,
    }),
  );
  return rows.map((r) => dbOrderToStorefront(r as DbOrderRow));
}

async function detailOf(
  ctx: MobileContext,
  order: Order,
  updatedAt: Date | string,
  customerAccountId: string | null,
): Promise<OrderDetail> {
  const iso = typeof updatedAt === "string" ? updatedAt : updatedAt.toISOString();
  const buyerContact = ctx.tenant.has(FEATURES.STORE_BUYER_CONTACT);
  const others = buyerContact ? await sameBuyerOrders(ctx, order) : [];
  return {
    ...toOrderDetail(order, currencyOf(ctx), iso, { storeName: storeNameOf(ctx), others, buyerContact }),
    chatKey: customerAccountId ? customerKey(customerAccountId) : null,
  };
}

export async function getOrder(ctx: MobileContext, id: string): Promise<OrderDetail | null> {
  const row = await withTenant(ctx.tenantId, (db) =>
    db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id } }),
  );
  return row ? detailOf(ctx, dbOrderToStorefront(row as DbOrderRow), row.updatedAt, row.customerAccountId) : null;
}

export type UpdateOutcome =
  | { kind: "ok"; order: OrderDetail }
  | { kind: "conflict"; current: OrderDetail }
  | { kind: "not_found" }
  | { kind: "invalid"; message: string };

/**
 * The fields the mobile app may change — the same caps as the web admin's
 * cleanPatch. paymentStatus is deliberately NOT accepted: the web admin has no
 * control for it either, and "paid" must never be set by opening a screen.
 */
function mobilePatch(body: Partial<OrderUpdateRequest>): Prisma.StorefrontOrderUpdateInput | null {
  const data: Prisma.StorefrontOrderUpdateInput = {};
  if (body.status !== undefined) {
    if (!isOrderStatus(body.status)) return null;
    data.status = body.status;
  }
  if (typeof body.courier === "string") data.courier = body.courier.trim().slice(0, 120);
  if (typeof body.trackingNumber === "string") data.trackingNumber = body.trackingNumber.trim().slice(0, 120);
  if (typeof body.shippingNote === "string") data.shippingNote = body.shippingNote.slice(0, 500);
  return data;
}

export async function updateOrder(
  ctx: MobileContext,
  id: string,
  body: Record<string, unknown>,
): Promise<UpdateOutcome> {
  const expected = new Date(typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : "");
  if (Number.isNaN(expected.getTime())) {
    return { kind: "invalid", message: "Reload the order and try again." };
  }
  const patch = mobilePatch(body as Partial<OrderUpdateRequest>);
  if (!patch) return { kind: "invalid", message: "That status isn't available." };
  let buyerChannel: BuyerChannel | null | undefined;
  if (body.buyerChannel !== undefined) {
    if (!ctx.tenant.has(FEATURES.STORE_BUYER_CONTACT)) {
      return { kind: "invalid", message: "Buyer contact isn't turned on for this store." };
    }
    const parsed = parseBuyerChannelInput(body.buyerChannel);
    if (!parsed.ok) return { kind: "invalid", message: parsed.error };
    buyerChannel = parsed.value;
  }
  if (Object.keys(patch).length === 0 && buyerChannel === undefined) {
    return { kind: "invalid", message: "Nothing to save." };
  }

  const res = await applyOrderStatusChange(
    ctx.tenantId,
    id,
    patch as Prisma.StorefrontOrderUpdateInput & { status?: Order["status"] },
    ctx.slug,
    { expectedUpdatedAt: expected, buyerChannel },
  );
  if (res.ok) return { kind: "ok", order: await detailOf(ctx, res.order, res.updatedAt, res.customerAccountId) };
  if (res.conflict) {
    return { kind: "conflict", current: await detailOf(ctx, res.current, res.updatedAt, res.customerAccountId) };
  }
  return { kind: "not_found" };
}

/** Soft-delete (Trash) — identical to trashStorefrontOrdersAction. Moves no stock. */
export async function trashOrder(ctx: MobileContext, id: string): Promise<boolean> {
  const res = await withTenant(ctx.tenantId, (db) =>
    db.storefrontOrder.updateMany({ where: { ...ACTIVE_ORDERS_WHERE, id }, data: { deletedAt: new Date() } }),
  );
  revalidateOrders(ctx.tenantId);
  return res.count === 1;
}

/** Undo a trash — identical to restoreStorefrontOrdersAction. */
export async function restoreOrder(ctx: MobileContext, id: string): Promise<boolean> {
  const res = await withTenant(ctx.tenantId, (db) =>
    db.storefrontOrder.updateMany({ where: { ...TRASHED_ORDERS_WHERE, id }, data: { deletedAt: null } }),
  );
  revalidateOrders(ctx.tenantId);
  return res.count === 1;
}

// ── Order editor (items, customer, address) ─────────────────────────────────
// The app door into lib/orders/order-edit.server.ts — the website's
// editStorefrontOrderAction runs the very same engine.

const EDIT_THUMB_PX = 96;

function symbolOf(ctx: MobileContext): string {
  const c = currencyOf(ctx);
  return typeof c === "string" && c.trim() ? c : "₱";
}

export async function getOrderEditView(ctx: MobileContext, id: string): Promise<OrderEditView | null> {
  const row = await withTenant(ctx.tenantId, (db) =>
    db.storefrontOrder.findFirst({ where: { ...ACTIVE_ORDERS_WHERE, id } }),
  );
  if (!row) return null;
  const order = dbOrderToStorefront(row as DbOrderRow);
  const [{ mode, reason }, catalog] = await Promise.all([
    resolveOrderEditMode(ctx.tenantId, order),
    loadEditCatalog(ctx.tenantId),
  ]);
  const s = order.shipping;
  return {
    updatedAt: row.updatedAt.toISOString(),
    orderNumber: order.orderNumber || order.id.slice(0, 8),
    mode,
    lockReason: reason,
    currencySymbol: symbolOf(ctx),
    movesStock: !order.imported && stockCurrentlyDeducted(order.statusHistory ?? []),
    lines: order.items.map((it, index) => ({
      index,
      name: it.name,
      productId: it.productId ?? null,
      variation: it.variation ?? null,
      qty: it.qty,
      price: it.price,
    })),
    customer: { name: order.customer.name, email: order.customer.email, phone: order.customer.phone },
    shipping: {
      address: s.address,
      barangay: s.barangay,
      city: s.city,
      province: s.province,
      postal: s.postal,
      country: s.country,
      fee: s.fee || 0,
    },
    fixed: {
      discount: order.discount?.amount || 0,
      adminFee: order.adminFee?.amount || 0,
      paymentFee: order.paymentFee?.amount || 0,
    },
    options: editOptions(catalog, editPriceScope(order)).map((o) => ({
      key: o.key,
      productId: o.productId,
      variation: o.variation,
      name: o.name,
      price: o.price,
      stock: o.stock,
      imageUrl: o.image ? imageUrl(o.image, { width: EDIT_THUMB_PX, height: EDIT_THUMB_PX }) : null,
    })),
  };
}

export async function editOrder(ctx: MobileContext, id: string, body: Record<string, unknown>): Promise<UpdateOutcome> {
  const expected = typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : "";
  if (!expected) return { kind: "invalid", message: "Reload the order and try again." };
  const { expectedUpdatedAt: _e, ...edit } = body; // eslint-disable-line @typescript-eslint/no-unused-vars
  const res = await saveOrderEdit(ctx.tenantId, id, edit, {
    expectedUpdatedAt: expected,
    actor: ctx.actor.kind === "owner" ? "owner" : `staff:${(ctx.actor as { id?: string }).id ?? ""}`,
    slug: ctx.slug,
  });
  if (res.ok) return { kind: "ok", order: await detailOf(ctx, res.order, res.updatedAt, res.customerAccountId) };
  if (res.conflict) {
    const current = await getOrder(ctx, id);
    return current ? { kind: "conflict", current } : { kind: "not_found" };
  }
  if (res.error === "Order not found.") return { kind: "not_found" };
  return { kind: "invalid", message: res.error };
}
