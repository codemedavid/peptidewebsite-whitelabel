"use client";

import { orderCurrencySymbol } from "@/lib/storefront/markets";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Brand, Order } from "../types";
import {
  listStorefrontOrdersAction,
  trashStorefrontOrdersAction,
  restoreStorefrontOrdersAction,
  purgeStorefrontOrdersAction,
  bulkUpdateStorefrontOrderStatusAction,
} from "@/actions/orders";
import { formatMoney } from "@/lib/storefront/currency";
import {
  applyOrderFilter,
  isFiltered,
  paymentCounts,
  statusCounts,
  type OrderListFilter,
  type PaymentFilter,
  type StatusFilter,
} from "@/lib/storefront/order-list-filter";

const PAYMENT_OPTIONS: { value: PaymentFilter; label: string }[] = [
  { value: "all", label: "All payments" },
  { value: "unpaid", label: "Not confirmed" },
  { value: "paid", label: "Paid" },
];

const STATUS_OPTIONS: { value: Order["status"]; label: string }[] = [
  { value: "new", label: "New" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "ready", label: "Ready" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];

function totalOf(o: Order): number {
  // Re-totalled by Ligwak → that is the order's total.
  if (o.adjustedTotal != null) return o.adjustedTotal;
  return Math.max(
    0,
    (o.items || []).reduce((s, i) => s + (i.price || 0) * (i.qty || 1), 0) -
      (o.discount?.amount || 0) +
      (o.shipping?.fee || 0) +
      (o.adminFee?.amount || 0) +
      (o.paymentFee?.amount || 0),
  );
}


function formatDate(d: string): string {
  const dt = new Date(d);
  return `${dt.getMonth() + 1}/${dt.getDate()}/${dt.getFullYear()}`;
}

function formatTime(d: string): string {
  return new Date(d).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

function OrderStatusPill({ status }: { status: Order["status"] }) {
  const labels: Record<Order["status"], string> = {
    new: "🕐 New",
    confirmed: "Confirmed",
    processing: "📦 Processing",
    ready: "✅ Ready",
    shipped: "Shipped",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  return (
    <span className={`admin-pill admin-pill--${status}`}>
      {labels[status] || status}
    </span>
  );
}

function PaymentStatusPill({ status }: { status: Order["paymentStatus"] }) {
  if (status === "paid")
    return <span className="admin-pill admin-pill--paid">✓ Paid</span>;
  if (status === "pending")
    return <span className="admin-pill admin-pill--pending">Pending</span>;
  return null;
}

/**
 * Narrow the screen to one folder of orders — a group buy's, or the ones
 * outside every round (AdminOrdersHub). Every count, filter, search and bulk
 * action then works on that slice only; without a scope the screen is the
 * store-wide list it always was.
 */
export type OrdersScope = {
  title: string;
  backLabel: string;
  onBack: () => void;
  includes: (orderId: string) => boolean;
  /** Rendered above the status cards — the round's numbers and reports. */
  header?: ReactNode;
  /** The trash is store-wide, so only the unfiltered folder offers it. */
  showTrash?: boolean;
  /** Open already filtered — the hub's "Review 3 new" / "Confirm 5 payments". */
  initialFilter?: OrderListFilter;
};

export function AdminOrders({
  brand,
  onBack,
  onView,
  scope,
}: {
  brand: Brand;
  onBack: () => void;
  onView: (o: Order) => void;
  scope?: OrdersScope;
}) {
  // Orders are DB-backed (source of truth). Load the tenant's set on mount and
  // re-fetch after deletes / on Refresh, rather than reading browser localStorage.
  const [allOrders, setOrders] = useState<Order[]>([]);
  const orders = useMemo(
    () => (scope ? allOrders.filter((o) => scope.includes(o.id)) : allOrders),
    [allOrders, scope],
  );
  const offersTrash = !scope || scope.showTrash === true;
  // The trash is fetched alongside the working list rather than on demand, so
  // the tab can carry a count and switching views costs nothing.
  const [trashed, setTrashed] = useState<Order[]>([]);
  const [view, setView] = useState<"active" | "trash">("active");
  const [loading, setLoading] = useState<boolean>(true);
  const [filter, setFilter] = useState<StatusFilter>(scope?.initialFilter?.status ?? "all");
  const [payment, setPayment] = useState<PaymentFilter>(scope?.initialFilter?.payment ?? "all");
  const [query, setQuery] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<Order["status"]>("confirmed");
  const [busy, setBusy] = useState<boolean>(false);

  /** Order totals are the STORE's money — printed in the store's currency, not
   *  the peso this table used to hardcode. */
  const money = (n: number, o?: Order) => formatMoney(n, o ? orderCurrencySymbol(o, brand.currency) : brand.currency);

  const refresh = useCallback(async () => {
    setLoading(true);
    const [live, binned] = await Promise.all([
      listStorefrontOrdersAction(),
      listStorefrontOrdersAction("trash"),
    ]);
    if ("ok" in live) setOrders(live.orders);
    else alert(live.error);
    if ("ok" in binned) setTrashed(binned.orders);
    setLoading(false);
  }, []);

  const showingTrash = view === "trash";
  const visible = showingTrash ? trashed : orders;

  /** Switching views clears the selection — the ids belong to the other list. */
  const switchView = (next: "active" | "trash") => {
    setView(next);
    setSelected(new Set());
    setFilter("all");
    setPayment("all");
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Each facet counts under the other's choice, so a tile's number is exactly
  // what clicking it shows (lib/storefront/order-list-filter.ts).
  const stats = useMemo(() => statusCounts(orders, payment), [orders, payment]);
  const payStats = useMemo(() => paymentCounts(orders, filter), [orders, filter]);
  const activeFilter: OrderListFilter = { status: filter, payment };
  const clearFilters = () => {
    setFilter("all");
    setPayment("all");
  };

  const filtered = useMemo(() => {
    // The trash has no tiles to set a filter from, so it is never filtered.
    let list = showingTrash ? visible : applyOrderFilter(visible, { status: filter, payment });
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (o) =>
          (o.orderNumber || "").toLowerCase().includes(q) ||
          o.id.toLowerCase().includes(q) ||
          o.customer?.name?.toLowerCase().includes(q) ||
          o.customer?.email?.toLowerCase().includes(q) ||
          o.customer?.phone?.includes(q),
      );
    }
    return list;
  }, [visible, showingTrash, filter, payment, query]);

  const cards: { id: StatusFilter; label: string }[] = [
    { id: "all", label: "All Orders" },
    ...STATUS_OPTIONS.map((s) => ({ id: s.value, label: s.label })),
  ];

  const toggle = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  const toggleAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map((o) => o.id)));
  };

  /** Run one bulk mutation, then re-read both lists so the counts stay honest. */
  const runBulk = async (action: () => Promise<{ ok: true } | { error: string }>) => {
    if (busy) return;
    setBusy(true);
    const res = await action();
    setBusy(false);
    if ("error" in res) {
      alert(res.error);
      return;
    }
    setSelected(new Set());
    await refresh();
  };

  const trashSelected = async () => {
    if (!selected.size) return;
    if (!confirm(`Move ${selected.size} order(s) to the trash?`)) return;
    await runBulk(() => trashStorefrontOrdersAction([...selected]));
  };

  const restoreSelected = async () => {
    if (!selected.size) return;
    await runBulk(() => restoreStorefrontOrdersAction([...selected]));
  };

  // The one irreversible button in the screen, so it asks for the word rather
  // than an OK a hand already on the mouse can give by reflex.
  const purge = async (ids: string[], what: string) => {
    if (!ids.length) return;
    const typed = prompt(
      `Permanently delete ${what}? This cannot be undone.\n\nType DELETE to confirm.`,
    );
    if (typed?.trim().toUpperCase() !== "DELETE") return;
    await runBulk(() => purgeStorefrontOrdersAction(ids));
  };

  const bulkChangeStatus = async () => {
    if (!selected.size || busy) return;
    const label = STATUS_OPTIONS.find((s) => s.value === bulkStatus)?.label ?? bulkStatus;
    if (!confirm(`Change ${selected.size} order(s) to "${label}"?`)) return;
    setBusy(true);
    const res = await bulkUpdateStorefrontOrderStatusAction([...selected], bulkStatus);
    setBusy(false);
    if ("error" in res) {
      alert(res.error);
      return;
    }
    setSelected(new Set());
    await refresh();
  };

  // Still here, but no longer the end of the world: everything lands in the
  // trash, where it can be picked back out.
  const trashAll = async () => {
    if (!orders.length) return;
    if (!confirm(`Move ALL ${orders.length} orders to the trash?`)) return;
    await runBulk(() => trashStorefrontOrdersAction(orders.map((o) => o.id)));
  };

  return (
    <div className="admin">
      <main className="admin__inner">
        <div className="admin-table__head">
          <h1 className="admin-table__title">
            <a
              className="admin-table__title-back"
              href="#"
              onClick={(e) => {
                e.preventDefault();
                (scope?.onBack ?? onBack)();
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
              {scope?.backLabel ?? "Dashboard"}
            </a>
            <span>{scope?.title ?? "Orders Management"}</span>
          </h1>
          <button
            className="admin-btn"
            onClick={() => void refresh()}
            disabled={loading}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            Refresh
          </button>
        </div>

        {scope?.header}

        {offersTrash && (
        <div className="admin-orders__views" role="tablist" aria-label="Orders or trash">
          <button
            className={`admin-btn ${showingTrash ? "" : "admin-btn--primary"}`}
            role="tab"
            aria-selected={!showingTrash}
            onClick={() => switchView("active")}
          >
            Orders ({orders.length.toLocaleString()})
          </button>
          <button
            className={`admin-btn ${showingTrash ? "admin-btn--primary" : ""}`}
            role="tab"
            aria-selected={showingTrash}
            onClick={() => switchView("trash")}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
            Trash ({trashed.length.toLocaleString()})
          </button>
        </div>
        )}

        {showingTrash && (
          <div className="admin-note" style={{ marginBottom: 14 }}>
            Deleted orders wait here until you empty the trash. They count for
            nothing while they wait (no revenue, no reports, no stock), and
            restoring one puts it back exactly as it was.
          </div>
        )}

        {!showingTrash && (
        <>
        <div className="admin-orders__stats" role="group" aria-label="Filter by order status">
          {cards.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`admin-stat-mini ${filter === c.id ? "is-active" : ""}`}
              data-tint={c.id}
              aria-pressed={filter === c.id}
              onClick={() => setFilter(c.id)}
            >
              <span className="admin-stat-mini__label">{c.label}</span>
              <span className="admin-stat-mini__value">
                {stats[c.id].toLocaleString()}
              </span>
            </button>
          ))}
        </div>
        <div className="admin-orders__payfilter" role="group" aria-label="Filter by payment">
          <span className="admin-orders__payfilter-label">Payment</span>
          {PAYMENT_OPTIONS.map((p) => (
            <button
              type="button"
              key={p.value}
              className={`admin-orders__paychip admin-orders__paychip--${p.value}`}
              aria-pressed={payment === p.value}
              onClick={() => setPayment(p.value)}
            >
              {p.label}
              <span className="admin-orders__paychip-count">{payStats[p.value].toLocaleString()}</span>
            </button>
          ))}
          {isFiltered(activeFilter) && (
            <button type="button" className="admin-orders__payfilter-clear" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
        </>
        )}

        <div className="admin-orders__search">
          <label className="input-wrap">
            <svg
              className="input-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="7"></circle>
              <path d="m21 21-4.3-4.3"></path>
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by order number, customer name, email, or phone…"
            />
          </label>
        </div>

        <div className="admin-orders__bulkbar">
          <label className="admin-check">
            <input
              type="checkbox"
              checked={
                selected.size === filtered.length && filtered.length > 0
              }
              onChange={toggleAll}
            />
            <span>Select All ({filtered.length})</span>
          </label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {showingTrash ? (
              <>
                <button
                  className="admin-btn admin-btn--primary"
                  disabled={!selected.size || busy}
                  onClick={restoreSelected}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                  </svg>
                  {busy ? "Working…" : "Restore Selected"}
                </button>
                <button
                  className="admin-btn admin-btn--danger-soft"
                  disabled={!selected.size || busy}
                  onClick={() => void purge([...selected], `${selected.size} order(s)`)}
                >
                  Delete Permanently
                </button>
                <button
                  className="admin-btn admin-btn--danger"
                  disabled={!trashed.length || busy}
                  onClick={() =>
                    void purge(
                      trashed.map((o) => o.id),
                      `all ${trashed.length} order(s) in the trash`,
                    )
                  }
                >
                  Empty Trash
                </button>
              </>
            ) : (
              <>
                <div className="admin-orders__bulkstatus">
                  <label className="od-sr-only" htmlFor="bulk-status-select">
                    Change status of selected orders
                  </label>
                  <select
                    id="bulk-status-select"
                    className="admin-select"
                    value={bulkStatus}
                    disabled={!selected.size || busy}
                    onChange={(e) => setBulkStatus(e.target.value as Order["status"])}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="admin-btn"
                    disabled={!selected.size || busy}
                    onClick={bulkChangeStatus}
                  >
                    {busy ? "Updating…" : "Change Status"}
                  </button>
                </div>
                <button
                  className="admin-btn admin-btn--danger-soft"
                  disabled={!selected.size || busy}
                  onClick={trashSelected}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  </svg>
                  Move to Trash
                </button>
                {offersTrash && (
                <button
                  className="admin-btn admin-btn--danger"
                  disabled={!orders.length || busy}
                  onClick={trashAll}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  </svg>
                  Move All to Trash
                </button>
                )}
              </>
            )}
          </div>
        </div>

        {filtered.map((o) => (
          <div
            key={o.id}
            className={`admin-order-card ${selected.has(o.id) ? "is-selected" : ""}`}
          >
            <div className="admin-order-card__top">
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={selected.has(o.id)}
                  onChange={() => toggle(o.id)}
                />
              </label>
              <div className="admin-order-card__id">Order {o.orderNumber || `#${o.id.slice(0, 8)}`}</div>
              <OrderStatusPill status={o.status} />
              <PaymentStatusPill status={o.paymentStatus} />
              {/* Placed through the gated reseller catalog, so its lines were
                  priced at the wholesale tier rather than retail. Server-stamped
                  at placement (orders.ts stampResellerOrder) — the buyer can't
                  set it. Worth a flag in the list because a reseller order looks
                  wrong at a glance otherwise: big quantities at prices below the
                  ones on the shelf. */}
              {o.orderType === "reseller" && (
                <span className="admin-order-card__reseller-flag" title="Placed through the reseller portal at wholesale pricing">
                  🤝 Reseller
                </span>
              )}
              {/* A request the buyer typed is easy to ship straight past when
                  the list shows no sign of it. The full text lives on the
                  order detail — this is only the tell that there IS one. */}
              {o.customerNote?.trim() && (
                <span
                  className="admin-order-card__note-flag"
                  title={o.customerNote}
                >
                  📝 Note
                </span>
              )}
              {o.customer.needle && (
                <span className="admin-order-card__note-flag" title={`Needle size: ${o.customer.needle}`}>
                  💉 {o.customer.needle}
                </span>
              )}
            </div>
            <div className="admin-order-card__row">
              <div>
                <div className="admin-order-card__col-label">Customer</div>
                <div className="admin-order-card__col-main">
                  {o.customer?.name}
                </div>
                <div className="admin-order-card__col-sub">
                  {o.customer?.email}
                </div>
              </div>
              <div>
                <div className="admin-order-card__col-label">Items</div>
                <div className="admin-order-card__col-main">
                  {o.items.reduce((sum, i) => sum + (i.qty || 1), 0)} item(s)
                </div>
                <div className="admin-order-card__col-sub">
                  {o.items.length} product(s)
                </div>
              </div>
              <div>
                <div className="admin-order-card__col-label">Total</div>
                <div className="admin-order-card__col-main">
                  {money(totalOf(o), o)}
                </div>
                <div className="admin-order-card__col-sub">
                  + {money(o.shipping?.fee || 0, o)} shipping
                  {(o.adminFee?.amount ?? 0) > 0 && <> · + {money(o.adminFee!.amount, o)} fee</>}
                </div>
              </div>
              <div>
                <div className="admin-order-card__col-label">
                  {showingTrash && o.deletedAt ? "Deleted" : "Date"}
                </div>
                <div className="admin-order-card__col-main">
                  {formatDate(showingTrash && o.deletedAt ? o.deletedAt : o.date)}
                </div>
                <div className="admin-order-card__col-sub">
                  {formatTime(showingTrash && o.deletedAt ? o.deletedAt : o.date)}
                </div>
              </div>
              {showingTrash ? (
                // No View Details from the trash: the detail screen edits status
                // and tracking, and the server refuses both on a trashed order.
                // Restore it first, then open it.
                <button
                  className="admin-order-card__view"
                  disabled={busy}
                  onClick={() => void runBulk(() => restoreStorefrontOrdersAction([o.id]))}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                  </svg>
                  Restore
                </button>
              ) : (
                <button
                  className="admin-order-card__view"
                  onClick={() => onView(o)}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  View Details
                </button>
              )}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="admin-empty-set" style={{ padding: "60px 20px" }}>
            {loading
              ? "Loading orders…"
              : showingTrash
                ? "The trash is empty. Nothing has been deleted."
                : payment === "unpaid" && !query.trim()
                  ? "All caught up. No payments waiting to be confirmed here."
                  : "No orders match the current filter."}
            {!loading && !showingTrash && isFiltered(activeFilter) && (
              <div style={{ marginTop: 14 }}>
                <button type="button" className="admin-btn" onClick={clearFilters}>
                  Show all orders
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
