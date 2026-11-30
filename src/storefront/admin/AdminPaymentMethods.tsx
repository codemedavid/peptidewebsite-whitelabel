"use client";

import { methodMarkets, methodSellsIn, normalizeMethodMarkets } from "@/lib/storefront/intl-market";
import { useRef, useState } from "react";
import type { Brand, PaymentMethod } from "../types";
import { useStore } from "../store";
import { uploadStorefrontImageAction } from "@/actions/media";
import { qrphFeePercent } from "@/lib/storefront/payment-fee";

// Editing state includes an optional _new flag not present on PaymentMethod.
type EditingMethod = PaymentMethod & { _new?: boolean };

function AdminPaymentMethodForm({
  brand,
  method,
  qrphEntitled,
  paidAccessEntitled,
  dualMarket,
  onCancel,
  onSave,
}: {
  brand: Brand;
  method: EditingMethod;
  /** Whether this tenant may charge the QR PH processing fee. Off hides the tag
   *  field but never clears a tag already saved — the operator can grant the
   *  feature back and the owner's choice is still there. */
  qrphEntitled: boolean;
  /** Whether this tenant has Paid Access group buys (GB module + paid access).
   *  Same hide-don't-clear rule as qrphEntitled. */
  paidAccessEntitled: boolean;
  /** Dual-currency store: show the Local / International cart ticks. Same
   *  hide-don't-clear rule as the tags above. */
  dualMarket: boolean;
  onCancel: () => void;
  onSave: (m: EditingMethod) => void;
}) {
  const [name, setName]       = useState<string>(method.name || "");
  const [number, setNumber]   = useState<string>(method.number || "");
  const [account, setAccount] = useState<string>(method.account || "");
  const [qrImage, setQrImage] = useState<string>(method.qrImage || "");
  const [qrph, setQrph]       = useState<boolean>(method.qrph === true);
  const [rate, setRate] = useState(String(qrphFeePercent(method)));
  const rateValid = rate.trim() !== "" && Number.isFinite(Number(rate)) && Number(rate) >= 0 && Number(rate) <= 100;
  const [paidAccess, setPaidAccess] = useState<boolean>(method.paidAccess === true);
  const [markets, setMarkets] = useState(methodMarkets(method));
  const [drag, setDrag]       = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canSave = name.trim() && number.trim() && account.trim() && !uploading && (!qrph || rateValid);

  // Upload the QR image to the tenant's ImageKit folder and keep the hosted URL.
  const handleImage = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Please pick an image file.");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "payment-qr");
      const res = await uploadStorefrontImageAction(fd);
      if ("url" in res) setQrImage(res.url);
      else alert(res.error);
    } catch {
      alert("Image upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="admin pay-page">
      <header className="admin-form__bar">
        <button className="admin-form__back" onClick={onCancel}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          Back
        </button>
        <h1 className="admin-form__title">
          {method._new ? "Add Payment Method" : "Edit Payment Method"}
        </h1>
        <div className="admin-form__bar-spacer"></div>
        <button className="admin-form__cancel" onClick={onCancel}>Cancel</button>
        <button className="admin-form__save"
          onClick={() =>
            onSave({
              ...method,
              name,
              number,
              account,
              qrImage,
              qrph,
              ...(qrph && rateValid ? { qrphFeePercent: Number(rate) } : {}),
              paidAccess,
              // Only a non-default choice is stored (absent = Local only).
              markets: normalizeMethodMarkets(markets),
            })
          }
          disabled={!canSave}>
          Save
        </button>
      </header>

      <div className="admin-form__body" style={{ maxWidth: 760 }}>
        <div className="pay-form-card">
          <div className="admin-field" style={{ marginBottom: 22 }}>
            <label className="admin-field__label">
              Payment Method Name<span style={{ color: "var(--brand-accent)" }}>*</span>
            </label>
            <input className="admin-input" value={name}
              placeholder="e.g., GCash, Maya, Bank Transfer"
              onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="admin-field" style={{ marginBottom: 22 }}>
            <label className="admin-field__label">
              Account Number/Phone<span style={{ color: "var(--brand-accent)" }}>*</span>
            </label>
            <input className="admin-input" value={number}
              placeholder="09XX XXX XXXX or Account: 1234-5678-9012"
              onChange={(e) => setNumber(e.target.value)} />
          </div>

          <div className="admin-field" style={{ marginBottom: 22 }}>
            <label className="admin-field__label">
              Account Name<span style={{ color: "var(--brand-accent)" }}>*</span>
            </label>
            <input className="admin-input" value={account}
              placeholder="ACCOUNT NAME"
              onChange={(e) => setAccount(e.target.value)} />
          </div>

          {dualMarket && (
            <div className="admin-field" style={{ marginBottom: 22 }}>
              <span className="admin-field__label">Show this method in</span>
              <div className="admin-form__inline-row" style={{ gap: 18 }}>
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={markets.local}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMarkets({ ...markets, local: e.target.checked })}
                  />
                  <span>Local cart ({brand.currency || "₱"})</span>
                </label>
                <label className="admin-check">
                  <input
                    type="checkbox"
                    checked={markets.international && !qrph}
                    disabled={qrph}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setMarkets({ ...markets, international: e.target.checked })
                    }
                  />
                  <span>International cart (USD)</span>
                </label>
              </div>
              <div className="admin-field__hint">
                Each cart checks out with its own payment methods, e.g. GCash for Local, PayPal or a
                USD bank account for International.
                {qrph ? " QR PH is a peso payment, so it's Local only." : ""}
                {!markets.local && !markets.international ? " Tick at least one, or no shopper will see this method." : ""}
              </div>
            </div>
          )}

          {qrphEntitled && (
            <div className="admin-field" style={{ marginBottom: 22 }}>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={qrph}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setQrph(e.target.checked)
                  }
                />
                <span>QR PH account</span>
              </label>
              {qrph && (
                <div style={{ marginTop: 12 }}>
                  <label className="admin-field__label" htmlFor="qrph-rate">Processing fee (%)</label>
                  <input id="qrph-rate" className="admin-input" type="number" min="0" max="100" step="any"
                    value={rate} onChange={(e) => setRate(e.target.value)}
                    aria-invalid={!rateValid} aria-describedby="qrph-rate-hint" />
                  <div id="qrph-rate-hint" className="admin-field__hint">
                    {rateValid ? "Added to the order total when paying with this method. Set 0 to charge no fee."
                      : "Enter a percentage between 0 and 100."}
                  </div>
                </div>
              )}
            </div>
          )}

          {paidAccessEntitled && (
            <div className="admin-field" style={{ marginBottom: 22 }}>
              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={paidAccess}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setPaidAccess(e.target.checked)
                  }
                />
                <span>Group buy join fee only (Paid Access)</span>
              </label>
              <div className="admin-field__hint">
                Shown only on a group buy&apos;s join payment step, never at
                checkout. If no method is tagged, the join step shows your
                checkout methods.
              </div>
            </div>
          )}

          <div className="admin-field">
            <label className="admin-field__label">QR Code Image (Optional)</label>
            <div className="admin-field__hint" style={{ marginBottom: 14 }}>
              Upload a QR code image or paste an image URL. If upload fails, you can use the URL input below.
            </div>
            <div
              className={`admin-image-drop ${drag ? "is-dragover" : ""}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                void handleImage(e.dataTransfer.files?.[0]);
              }}
            >
              {uploading ? (
                <div className="admin-image-drop__title">Uploading…</div>
              ) : qrImage ? (
                <div className="admin-image-drop__preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrImage} alt="QR preview" />
                </div>
              ) : (
                <>
                  <div className="admin-image-drop__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                         strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2"/>
                      <circle cx="9" cy="9" r="2"/>
                      <path d="m21 15-3.1-3.1a2 2 0 0 0-2.81.01L6 21"/>
                    </svg>
                  </div>
                  <div className="admin-image-drop__title">Click to upload QR image</div>
                  <div className="admin-image-drop__sub">or drag and drop</div>
                  <div className="admin-image-drop__formats">
                    All image formats (JPG, PNG, WebP, SVG…), max 2 MB
                  </div>
                </>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => { void handleImage(e.target.files?.[0]); }}
              />
            </div>

            <div className="admin-image-actions">
              <button className="admin-image-btn" type="button"
                onClick={(e) => { e.stopPropagation(); fileRef.current?.click(); }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                     strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                Choose File
              </button>
              <span style={{ fontSize: 14, color: "var(--brand-text-muted)" }}>or enter URL below</span>
              {qrImage && (
                <button className="admin-image-btn admin-image-btn--secondary" type="button"
                  onClick={() => setQrImage("")}>Clear</button>
              )}
            </div>

            <div className="admin-field" style={{ marginTop: 16 }}>
              <label className="admin-field__label">Or enter image URL</label>
              <input
                className="admin-input"
                value={qrImage.startsWith("data:") ? "" : qrImage}
                placeholder="https://example.com/image.jpg"
                onChange={(e) => setQrImage(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminPaymentMethods({
  brand,
  onBack,
}: {
  brand: Brand;
  onBack: () => void;
}) {
  const { paymentMethods, setPaymentMethods } = useStore();
  const [editing, setEditing] = useState<EditingMethod | null>(null);
  // Default-OFF feature: undefined must read as NOT entitled, so a brand blob
  // rendered before page.tsx projected the flag shows no tag field.
  const qrphEntitled = brand.qrphFeeEntitled === true;
  // Same rule for the Paid Access join-fee tag: groupBuyCaps.paidAccess is
  // already ANDed with the Group Buy module switch server-side, so a store
  // without group buys never sees the field.
  const paidAccessEntitled = brand.groupBuyCaps?.paidAccess === true;

  const commit = (next: PaymentMethod[]) => setPaymentMethods(next);

  const startAdd = () =>
    setEditing({
      id: `pm${Date.now()}`,
      name: "",
      number: "",
      account: "",
      qrImage: "",
      order: paymentMethods.length + 1,
      active: true,
      _new: true,
    });

  const save = (m: EditingMethod) => {
    const exists = paymentMethods.some((x) => x.id === m.id);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { _new: _dropped, ...clean } = m;
    commit(
      exists
        ? paymentMethods.map((x) => (x.id === clean.id ? clean : x))
        : [...paymentMethods, clean],
    );
    setEditing(null);
  };

  const remove = (id: string) => {
    if (!confirm("Delete this payment method?")) return;
    commit(paymentMethods.filter((m) => m.id !== id));
  };

  const toggle = (id: string) => {
    commit(paymentMethods.map((m) => (m.id === id ? { ...m, active: !m.active } : m)));
  };

  if (editing) {
    return (
      <AdminPaymentMethodForm
        brand={brand}
        method={editing}
        qrphEntitled={qrphEntitled}
        paidAccessEntitled={paidAccessEntitled}
        dualMarket={brand.dualMarket === true}
        onCancel={() => setEditing(null)}
        onSave={save}
      />
    );
  }

  return (
    <div className="admin pay-page">
      <main className="admin__inner">
        <div className="admin-table__head">
          <h1 className="admin-table__title">
            <a
              className="admin-table__title-back"
              href="#"
              onClick={(e) => { e.preventDefault(); onBack(); }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 12H5M12 19l-7-7 7-7"/>
              </svg>
              Dashboard
            </a>
            <span>Payment Methods</span>
          </h1>
          <button className="admin-btn" onClick={startAdd}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                 strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add Payment Method
          </button>
        </div>

        <div className="pay-card-wrap">
          <h2 className="pay-card-wrap__head">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                 strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>
            </svg>
            Payment Methods
          </h2>

          {paymentMethods.map((m) => (
            <div key={m.id} className="pay-row">
              <div className="pay-row__avatar">
                {m.qrImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.qrImage} alt={m.name} />
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
                       strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>
                  </svg>
                )}
              </div>
              <div className="pay-row__body">
                <div className="pay-row__name">
                  {m.name || "Untitled"}
                  {qrphEntitled && m.qrph && (
                    <span className="pay-row__tag" title={`Adds a ${qrphFeePercent(m)}% processing fee at checkout`}>
                      QR PH · {qrphFeePercent(m)}%
                    </span>
                  )}
                  {paidAccessEntitled && m.paidAccess && (
                    <span className="pay-row__tag" title="Shown only on the group buy join payment step">
                      Join fee
                    </span>
                  )}
                  {brand.dualMarket === true && (
                    <span className="pay-row__tag" title="Which cart offers this method">
                      {[methodSellsIn(m, "local") && "Local", methodSellsIn(m, "international") && "International"]
                        .filter(Boolean)
                        .join(" + ") || "Hidden"}
                    </span>
                  )}
                </div>
                {m.number && <div className="pay-row__num">{m.number}</div>}
                <div className="pay-row__account">Account: {m.account || "—"}</div>
                <div className="pay-row__meta">ID: {m.id} · Order: #{m.order}</div>
              </div>
              <div className="pay-row__actions">
                <button
                  className={`pay-row__active-pill ${m.active ? "" : "is-off"}`}
                  onClick={() => toggle(m.id)}
                >
                  {m.active ? "Active" : "Inactive"}
                </button>
                <button className="pay-row__edit-btn" onClick={() => setEditing({ ...m })} title="Edit">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                       strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>
                  </svg>
                </button>
                <button className="pay-row__delete-btn" onClick={() => remove(m.id)} title="Delete">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                       strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                  </svg>
                </button>
              </div>
            </div>
          ))}

          {paymentMethods.length === 0 && (
            <div className="admin-empty-set">
              No payment methods yet.
              <button className="admin-empty-set__cta" onClick={startAdd}>
                + Add your first method
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
