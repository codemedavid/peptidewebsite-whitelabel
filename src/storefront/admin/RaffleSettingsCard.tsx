"use client";

// Store admin → Raffle → settings card: window, prizes, how tickets are earned
// and bought, mechanics and permit. Reuses the Referrals page's rf-* styles.

import { useEffect, useState } from "react";

import {
  RAFFLE_MAX_PRIZE_PHOTOS,
  RAFFLE_MAX_PRIZES,
  RAFFLE_MECHANICS_MAX,
  RAFFLE_PERMIT_MAX,
  RAFFLE_PRIZE_NAME_MAX,
  RAFFLE_RULES_MAX,
  RAFFLE_TITLE_MAX,
  RAFFLE_TOTAL_SLOTS_MAX,
  raffleRules,
  type RafflePrize,
  type RafflePromo,
  type RaffleSlotSales,
} from "@/lib/storefront/raffle";
import { ImageInput } from "./site-builder/fields";

/** ISO instant → the value a <input type="datetime-local"> shows (local time). */
function toLocalInput(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** datetime-local value (local time) → ISO instant, or "". */
function fromLocalInput(v: string): string {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function AmountField({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    setText((t) => (Number(t) === value ? t : value ? String(value) : ""));
  }, [value]);
  return (
    <input
      className="admin-input"
      inputMode="decimal"
      type="number"
      min={0}
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(Number.isFinite(n) && n > 0 ? n : 0);
      }}
    />
  );
}

const SLOT_OPTIONS: { value: RaffleSlotSales; label: string; hint: string }[] = [
  { value: "off", label: "Don't sell slots", hint: "Tickets come from spending only." },
  { value: "with_order", label: "With an order", hint: "Extra slots can be added to a cart that has products." },
  {
    value: "standalone",
    label: "On their own too",
    hint: "Anyone can buy just a slot, with no products and no shipping. Check that your promo permit allows selling chances without a purchase.",
  },
];

export interface RaffleSettingsCardProps {
  draft: RafflePromo;
  currency: string;
  problem: string | null;
  dirty: boolean;
  saving: boolean;
  saveMsg: { ok: boolean; text: string } | null;
  onChange: (next: RafflePromo) => void;
  onSave: () => void;
}

export function RaffleSettingsCard({ draft, currency, problem, dirty, saving, saveMsg, onChange, onSave }: RaffleSettingsCardProps) {
  const set = <K extends keyof RafflePromo>(key: K, value: RafflePromo[K]) => onChange({ ...draft, [key]: value });
  const setPrize = (i: number, patch: Partial<RafflePrize>) =>
    set("prizes", draft.prizes.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const addPrize = () =>
    set("prizes", [...draft.prizes, { id: `prize${Date.now().toString(36)}`, name: "" }]);
  const removePrize = (i: number) => set("prizes", draft.prizes.filter((_, j) => j !== i));

  return (
    <section className="rf-card rf-program" aria-labelledby="rfl-set-h">
      <div className="rf-card__head">
        <h2 id="rfl-set-h" className="rf-card__title">Raffle settings</h2>
        <label className="rf-switch">
          <input type="checkbox" checked={draft.enabled} disabled={saving} onChange={(e) => set("enabled", e.target.checked)} />
          <span className="rf-switch__track" aria-hidden="true" />
          <span>{draft.enabled ? "Raffle on" : "Raffle off"}</span>
        </label>
      </div>

      <div className="rf-grid">
        <fieldset className="rf-field">
          <legend>Promo</legend>
          <label className="rf-input">
            <span>Title</span>
            <input className="admin-input" maxLength={RAFFLE_TITLE_MAX} value={draft.title} onChange={(e) => set("title", e.target.value)} />
          </label>
          <label className="rf-input">
            <span>Starts</span>
            <input className="admin-input" type="datetime-local" value={toLocalInput(draft.startsAt)} onChange={(e) => set("startsAt", fromLocalInput(e.target.value))} />
          </label>
          <label className="rf-input">
            <span>Ends (draw after this)</span>
            <input className="admin-input" type="datetime-local" value={toLocalInput(draft.endsAt)} onChange={(e) => set("endsAt", fromLocalInput(e.target.value))} />
          </label>
        </fieldset>

        <fieldset className="rf-field">
          <legend>How customers get tickets</legend>
          <label className="rf-input">
            <span>1 ticket for every ({currency}, 0 = spending earns nothing)</span>
            <AmountField label="Spend per ticket" value={draft.ticketEvery} onChange={(n) => set("ticketEvery", n)} />
          </label>
          <label className="rf-input">
            <span>Price per raffle slot ({currency})</span>
            <AmountField label="Raffle slot price" value={draft.slotPrice} onChange={(n) => set("slotPrice", n)} />
          </label>
          <label className="rf-input">
            <span>Total slots in this raffle (free + bought; 0 = no limit)</span>
            <input
              className="admin-input"
              type="number"
              inputMode="numeric"
              min={0}
              max={RAFFLE_TOTAL_SLOTS_MAX}
              step={1}
              value={draft.totalSlots || ""}
              placeholder="e.g. 250"
              onChange={(e) => set("totalSlots", Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            />
            <small>Raise it any time to open more slots when demand is high.</small>
          </label>
          <div className="rfl-radios" role="radiogroup" aria-label="Who can buy raffle slots">
            {SLOT_OPTIONS.map((o) => (
              <label key={o.value} className={`rfl-radio ${draft.slotSales === o.value ? "is-on" : ""}`}>
                <input
                  type="radio"
                  name="rfl-slot-sales"
                  checked={draft.slotSales === o.value}
                  disabled={o.value !== "off" && draft.slotPrice <= 0}
                  onChange={() => set("slotSales", o.value)}
                />
                <span>
                  <strong>{o.label}</strong>
                  <small>{o.hint}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <fieldset className="rf-field rfl-prizes">
        <legend>Prizes ({draft.prizes.length}/{RAFFLE_MAX_PRIZES})</legend>
        {draft.prizes.length === 0 && <p className="rf-muted">Add the prize shoppers can win. Its photo shows in the round bubble.</p>}
        {draft.prizes.map((p, i) => (
          <div key={p.id} className="rfl-prize">
            <span className="rfl-prize__thumb" aria-hidden="true">
              {p.image ? <img src={p.image} alt="" width={56} height={56} /> : <span>?</span>}
            </span>
            <div className="rfl-prize__fields">
              <label className="rf-input">
                <span>Prize {i + 1}</span>
                <input className="admin-input" maxLength={RAFFLE_PRIZE_NAME_MAX} placeholder="e.g. HIFU session" value={p.name} onChange={(e) => setPrize(i, { name: e.target.value })} />
              </label>
              <ImageInput label="Main photo (also the round bubble)" value={p.image ?? ""} onChange={(url) => setPrize(i, { image: url || undefined })} />
              <PrizeExtraPhotos
                photos={p.images ?? []}
                onChange={(images) => setPrize(i, { images: images.length > 0 ? images : undefined })}
              />
            </div>
            <button type="button" className="rf-btn rf-btn--ghost" onClick={() => removePrize(i)} aria-label={`Remove prize ${i + 1}`}>
              Remove
            </button>
          </div>
        ))}
        {draft.prizes.length < RAFFLE_MAX_PRIZES && (
          <button type="button" className="rf-btn rf-btn--ghost" onClick={addPrize}>+ Add a prize</button>
        )}
      </fieldset>

      <label className="rf-input">
        <span>Raffle rules shoppers must agree to (one per line; leave blank for the defaults below)</span>
        <textarea
          className="admin-textarea"
          rows={9}
          maxLength={RAFFLE_RULES_MAX}
          value={draft.rules}
          placeholder={raffleRules({ ...draft, rules: "" }).join("\n")}
          onChange={(e) => set("rules", e.target.value)}
        />
      </label>

      <div className="rf-grid">
        <label className="rf-input">
          <span>Mechanics shown to shoppers (optional)</span>
          <textarea className="admin-textarea" rows={4} maxLength={RAFFLE_MECHANICS_MAX} value={draft.mechanics} onChange={(e) => set("mechanics", e.target.value)} />
        </label>
        <div className="rf-field">
          <label className="rf-input">
            <span>DTI permit no. (optional)</span>
            <input className="admin-input" maxLength={RAFFLE_PERMIT_MAX} placeholder="e.g. FTEB 123456 Series of 2026" value={draft.permitNo} onChange={(e) => set("permitNo", e.target.value)} />
          </label>
          <label className="rfl-check">
            <input type="checkbox" checked={draft.showBubble} onChange={(e) => set("showBubble", e.target.checked)} />
            <span>Show the round prize bubble while shoppers browse</span>
          </label>
        </div>
      </div>

      <div className="rf-actions">
        {problem && draft.enabled && <p className="rf-error" role="alert">{problem}</p>}
        {saveMsg && <p className={saveMsg.ok ? "rf-ok" : "rf-error"} role="status">{saveMsg.text}</p>}
        <button type="button" className="rf-btn" disabled={!dirty || saving || (draft.enabled && !!problem)} onClick={onSave}>
          {saving ? "Saving…" : "Save raffle"}
        </button>
      </div>
    </section>
  );
}

/** A prize's extra photos: they follow the main photo in the shopper's
 *  swipeable carousel. A blank uploader at the end adds one more. */
function PrizeExtraPhotos({ photos, onChange }: { photos: string[]; onChange: (photos: string[]) => void }) {
  return (
    <div className="rfl-photos">
      <p className="rfl-photos__label">
        More photos for the carousel ({photos.length}/{RAFFLE_MAX_PRIZE_PHOTOS})
      </p>
      {photos.map((src, j) => (
        <div key={`${src}-${j}`} className="rfl-photos__row">
          <ImageInput
            label={`Photo ${j + 2}`}
            value={src}
            onChange={(url) => onChange(url ? photos.map((x, k) => (k === j ? url : x)) : photos.filter((_, k) => k !== j))}
          />
          <button type="button" className="rf-btn rf-btn--ghost" onClick={() => onChange(photos.filter((_, k) => k !== j))} aria-label={`Remove photo ${j + 2}`}>
            Remove
          </button>
        </div>
      ))}
      {photos.length < RAFFLE_MAX_PRIZE_PHOTOS && (
        <ImageInput label="Add a photo" value="" onChange={(url) => url && onChange([...photos, url])} />
      )}
    </div>
  );
}
