"use client";

// "Edit order" panel on the website's order screen: add products, change
// quantities or prices, remove items, and fix the customer's contact details,
// address and shipping fee. The preview runs the SAME pure rules the server
// saves with (lib/orders/order-edit), so the total shown is the total stored.
// The app's order editor (mobile/src/app/(app)/order/[id]/edit.tsx) calls the
// same server engine.

import { useEffect, useMemo, useState } from "react";
import { editStorefrontOrderAction, getOrderEditContextAction } from "@/actions/orders";
import { orderCurrencySymbol } from "@/lib/storefront/markets";
import { applyStockMoveToProducts } from "@/lib/storefront/inventory";
import { stockCurrentlyDeducted } from "@/lib/storefront/order-status";
import {
  applyOrderEdit,
  editOptions,
  editPriceScope,
  ORDER_EDIT_MAX_QTY,
  type OrderEditCustomer,
  type OrderEditInput,
  type OrderEditMode,
  type OrderEditShipping,
} from "@/lib/orders/order-edit";
import { useStore } from "../store";
import type { Brand, Order } from "../types";
import { computeOrderTotals, formatOrderMoney } from "./order-detail";
import "./order-editor.css";

type DraftLine = {
  key: string;
  index?: number;
  productId?: string;
  variation?: string;
  name: string;
  qty: number;
  /** Text so a half-typed price ("12.") isn't fought by the input. */
  price: string;
};

type EditCtx = { mode: OrderEditMode; reason: string | null; updatedAt: string | null };

interface AdminOrderEditorProps {
  brand: Brand;
  order: Order;
  onClose: () => void;
  onSaved: (order: Order) => void;
}

const SHIPPING_FIELDS: Array<{ key: Exclude<keyof OrderEditShipping, "fee">; label: string; wide?: boolean }> = [
  { key: "address", label: "Street address", wide: true },
  { key: "barangay", label: "Barangay" },
  { key: "city", label: "City" },
  { key: "province", label: "Province" },
  { key: "postal", label: "Postal code" },
  { key: "country", label: "Country" },
];

const CUSTOMER_FIELDS: Array<{ key: keyof OrderEditCustomer; label: string; type: string }> = [
  { key: "name", label: "Name", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "tel" },
];

function initialLines(order: Order): DraftLine[] {
  return order.items.map((it, index) => ({
    key: `i${index}`,
    index,
    productId: it.productId,
    variation: it.variation,
    name: it.name,
    qty: it.qty,
    price: String(it.price),
  }));
}

function toInput(lines: DraftLine[], customer: OrderEditCustomer, shipping: OrderEditShipping, priceEditable: boolean): OrderEditInput {
  return {
    lines: lines.map((l) => {
      const price = priceEditable && l.price.trim() !== "" ? Number(l.price) : undefined;
      const priced = price !== undefined && Number.isFinite(price) ? { price } : {};
      return l.index !== undefined
        ? { index: l.index, qty: l.qty, ...priced }
        : { productId: l.productId, ...(l.variation ? { variation: l.variation } : {}), qty: l.qty, ...priced };
    }),
    customer,
    shipping,
  };
}

const clampQty = (raw: string) => Math.max(1, Math.min(ORDER_EDIT_MAX_QTY, Math.floor(Number(raw) || 1)));
const moneyText = (raw: string) => raw.replace(/[^\d.]/g, "");

export function AdminOrderEditor({ brand, order, onClose, onSaved }: AdminOrderEditorProps) {
  const { products, setProducts } = useStore();
  const [ctx, setCtx] = useState<EditCtx | null>(null);
  const [loadError, setLoadError] = useState("");
  const [lines, setLines] = useState<DraftLine[]>(() => initialLines(order));
  const [customer, setCustomer] = useState<OrderEditCustomer>({
    name: order.customer.name ?? "",
    email: order.customer.email ?? "",
    phone: order.customer.phone ?? "",
  });
  const [shipping, setShipping] = useState<Omit<OrderEditShipping, "fee">>({
    address: order.shipping.address ?? "",
    barangay: order.shipping.barangay ?? "",
    city: order.shipping.city ?? "",
    province: order.shipping.province ?? "",
    postal: order.shipping.postal ?? "",
    country: order.shipping.country ?? "",
  });
  const [feeText, setFeeText] = useState(String(order.shipping.fee || 0));
  const [addKey, setAddKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let live = true;
    void getOrderEditContextAction(order.id).then((res) => {
      if (!live) return;
      if ("error" in res) setLoadError(res.error);
      else setCtx({ mode: res.mode, reason: res.reason, updatedAt: res.updatedAt });
    });
    return () => {
      live = false;
    };
  }, [order.id]);

  // Escape closes (unless a save is in flight).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const symbol = orderCurrencySymbol(order, brand.currency);
  const money = (n: number) => formatOrderMoney(n, symbol);
  const mode = ctx?.mode ?? "free";
  const linesEditable = mode !== "locked";
  const priceEditable = mode === "free";
  const options = useMemo(() => editOptions(products, editPriceScope(order)), [products, order]);
  const movesStock = !order.imported && stockCurrentlyDeducted(order.statusHistory ?? []);

  const input = useMemo(
    () => toInput(lines, customer, { ...shipping, fee: Number(feeText) || 0 }, priceEditable),
    [lines, customer, shipping, feeText, priceEditable],
  );
  const preview = useMemo(() => applyOrderEdit(order, input, products, new Date().toISOString()), [order, input, products]);
  const totals = preview.ok ? computeOrderTotals(preview.result.order) : null;
  const before = computeOrderTotals(order).total;
  const dirty = preview.ok && (preview.result.linesChanged || preview.result.detailsChanged);

  const patchLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const addLine = () => {
    const opt = options.find((o) => o.key === addKey);
    if (!opt) return;
    setLines((ls) => [
      ...ls,
      {
        key: `n${Date.now()}`,
        productId: opt.productId,
        ...(opt.variation ? { variation: opt.variation } : {}),
        name: opt.name,
        qty: 1,
        price: String(opt.price),
      },
    ]);
    setAddKey("");
  };

  const save = async () => {
    if (!preview.ok || !dirty || saving) return;
    setSaving(true);
    setSaveError("");
    const res = await editStorefrontOrderAction(order.id, input, ctx?.updatedAt ?? undefined);
    setSaving(false);
    if ("error" in res) {
      setSaveError(res.error);
      // Pick up the order's current version so a retry isn't refused as stale.
      const fresh = await getOrderEditContextAction(order.id);
      if (!("error" in fresh)) setCtx({ mode: fresh.mode, reason: fresh.reason, updatedAt: fresh.updatedAt });
      return;
    }
    // Mirror the server's stock move so the Inventory tab is right without a refresh.
    if (movesStock && preview.result.linesChanged && mode === "free") {
      const { restock, deduct } = preview.result;
      setProducts((ps) => applyStockMoveToProducts(applyStockMoveToProducts(ps, restock, "restock"), deduct, "deduct"));
    }
    onSaved(res.order);
  };

  return (
    <div className="oe-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <section className="oe-panel" role="dialog" aria-modal="true" aria-labelledby="oe-title">
        <header className="oe-head">
          <div>
            <p className="oe-kicker">Edit order</p>
            <h2 id="oe-title" className="oe-title">{order.orderNumber || `#${order.id.slice(0, 8)}`}</h2>
          </div>
          <button type="button" className="oe-x" onClick={onClose} disabled={saving} aria-label="Close editor">
            ×
          </button>
        </header>

        <div className="oe-body">
          {loadError && <p className="oe-alert oe-alert--danger">{loadError}</p>}
          {ctx?.reason && <p className="oe-alert">{ctx.reason}</p>}

          <fieldset className="oe-section" disabled={!linesEditable}>
            <legend className="oe-legend">Items</legend>
            <div className="oe-lines">
              <div className="oe-line oe-line--head" aria-hidden="true">
                <span>Item</span>
                <span>Qty</span>
                <span>Unit price</span>
                <span className="oe-num">Line total</span>
                <span />
              </div>
              {lines.map((l) => (
                <div key={l.key} className={`oe-line${l.index === undefined ? " oe-line--new" : ""}`}>
                  <span className="oe-name">
                    {l.name}
                    {l.index === undefined && <em className="oe-tag">New</em>}
                  </span>
                  <input
                    className="admin-input oe-qty"
                    type="number"
                    min={1}
                    max={ORDER_EDIT_MAX_QTY}
                    step={1}
                    value={l.qty}
                    aria-label={`Quantity of ${l.name}`}
                    onChange={(e) => patchLine(l.key, { qty: clampQty(e.target.value) })}
                  />
                  <label className="oe-price">
                    <span aria-hidden="true">{symbol}</span>
                    <input
                      className="admin-input"
                      inputMode="decimal"
                      value={l.price}
                      disabled={!priceEditable}
                      aria-label={`Unit price of ${l.name}`}
                      onChange={(e) => patchLine(l.key, { price: moneyText(e.target.value) })}
                    />
                  </label>
                  <span className="oe-num">{money((Number(l.price) || 0) * l.qty)}</span>
                  <button
                    type="button"
                    className="oe-remove"
                    onClick={() => removeLine(l.key)}
                    disabled={lines.length <= 1}
                    title={lines.length <= 1 ? "An order needs at least one item. Cancel the order instead." : "Remove item"}
                    aria-label={`Remove ${l.name}`}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="oe-add">
              <select className="admin-select" value={addKey} onChange={(e) => setAddKey(e.target.value)} aria-label="Product to add">
                <option value="">Add a product…</option>
                {options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.name} · {money(o.price)}
                    {o.stock !== null ? ` · ${o.stock} in stock` : ""}
                  </option>
                ))}
              </select>
              <button type="button" className="oe-btn" onClick={addLine} disabled={!addKey}>
                Add item
              </button>
            </div>
            {(order.discount?.amount ?? 0) > 0 && (
              <p className="oe-hint">
                The {order.discount?.code ? `"${order.discount.code}" ` : ""}discount stays at its original {money(order.discount?.amount ?? 0)}.
              </p>
            )}
            {movesStock && linesEditable && (
              <p className="oe-hint">This order is confirmed, so stock follows your changes: added items are deducted, removed ones go back.</p>
            )}
          </fieldset>

          <fieldset className="oe-section">
            <legend className="oe-legend">Customer</legend>
            <div className="oe-grid">
              {CUSTOMER_FIELDS.map((f) => (
                <label key={f.key} className="oe-field">
                  <span>{f.label}</span>
                  <input
                    className="admin-input"
                    type={f.type}
                    value={customer[f.key]}
                    onChange={(e) => setCustomer((c) => ({ ...c, [f.key]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="oe-section">
            <legend className="oe-legend">Shipping</legend>
            <div className="oe-grid">
              {SHIPPING_FIELDS.map((f) => (
                <label key={f.key} className={`oe-field${f.wide ? " oe-field--wide" : ""}`}>
                  <span>{f.label}</span>
                  <input className="admin-input" value={shipping[f.key]} onChange={(e) => setShipping((s) => ({ ...s, [f.key]: e.target.value }))} />
                </label>
              ))}
              <label className="oe-field">
                <span>Shipping fee</span>
                <input className="admin-input" inputMode="decimal" value={feeText} onChange={(e) => setFeeText(moneyText(e.target.value))} />
              </label>
            </div>
          </fieldset>
        </div>

        <footer className="oe-foot">
          <div className="oe-total" aria-live="polite">
            {totals ? (
              <>
                <span>New total</span>
                <strong>{money(totals.total)}</strong>
                {totals.total !== before && <s>{money(before)}</s>}
              </>
            ) : (
              <span className="oe-error">{preview.ok ? "" : preview.error}</span>
            )}
          </div>
          {saveError && (
            <p className="oe-error" role="alert">
              {saveError}
            </p>
          )}
          <div className="oe-actions">
            <button type="button" className="oe-btn oe-btn--ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="oe-btn oe-btn--primary" onClick={() => void save()} disabled={!dirty || saving || !ctx}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
