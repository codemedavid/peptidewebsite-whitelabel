"use client";

// Store-admin: Needle size choice at checkout (FEATURES.STORE_NEEDLE_CHOICE).
//
// The owner switches the question on, words it, and edits the sizes (label +
// real length in mm — the length drives the to-scale drawing). An optional
// real photo of the needles side by side can be uploaded. The preview is the
// SAME NeedleChoicePicker the checkout renders, so they can't drift.

import { useState } from "react";

import type { Brand } from "../types";
import { useStore } from "../store";
import { saveNeedleChoiceAction } from "@/actions/info-hub";
import { uploadStorefrontImageAction } from "@/actions/media";
import {
  DEFAULT_NEEDLE_CHOICE,
  MAX_NEEDLE_OPTIONS,
  MAX_NEEDLE_MM,
  MIN_NEEDLE_MM,
  normalizeNeedleChoice,
  type NeedleOption,
} from "@/lib/storefront/needle-choice";
import { NeedleChoicePicker } from "../components/NeedleChoicePicker";
import "./info-hub.css";

export function AdminNeedleChoice({ brand, onBack }: { brand: Brand; onBack: () => void }) {
  const { setTweak, toast } = useStore();
  const initial = brand.needleChoice ?? DEFAULT_NEEDLE_CHOICE;
  const [enabled, setEnabled] = useState(initial.enabled);
  const [label, setLabel] = useState(initial.label);
  const [help, setHelp] = useState(initial.help);
  const [required, setRequired] = useState(initial.required);
  const [options, setOptions] = useState<NeedleOption[]>(initial.options);
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl ?? "");
  const [previewPick, setPreviewPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const draft = { enabled, label, help, required, options, photoUrl };
  const preview = normalizeNeedleChoice({ ...draft, enabled: true });

  const updateOption = (i: number, patch: Partial<NeedleOption>) =>
    setOptions((prev) => prev.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const addOption = () =>
    setOptions((prev) => [...prev, { id: `n${Date.now().toString(36)}`, label: "", lengthMm: 6 }]);

  const removeOption = (i: number) => setOptions((prev) => prev.filter((_, j) => j !== i));

  const handlePhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "needle");
      const res = await uploadStorefrontImageAction(fd);
      if ("url" in res) setPhotoUrl(res.url);
      else toast(res.error);
    } catch {
      toast("Photo upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await saveNeedleChoiceAction(draft);
      if ("error" in res) {
        toast(res.error);
        return;
      }
      const clean = normalizeNeedleChoice(draft);
      setOptions(clean.options);
      setTweak({ needleChoice: clean });
      toast(clean.enabled ? "Needle choice is on at checkout" : "Needle choice saved (off)");
    } catch {
      toast("Couldn't save. Please sign in again and retry.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin">
      <header className="admin-form__bar">
        <button className="admin-form__back" onClick={onBack}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Dashboard
        </button>
        <h1 className="admin-form__title">💉 Needle Size Choice</h1>
        <div className="admin-form__bar-spacer" />
        <button className="admin-form__save" onClick={save} disabled={saving || uploading}>
          {saving ? "Saving…" : "Save"}
        </button>
      </header>

      <div className="admin-form__body">
        <div className="admin-form__card">
          <div className="admin-field">
            <label className="admin-check">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span>Ask customers to choose a needle size at checkout</span>
            </label>
          </div>
          <div className="admin-field">
            <label className="admin-check">
              <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
              <span>Required (they can&rsquo;t place the order without choosing)</span>
            </label>
          </div>
          <div className="admin-field">
            <label className="admin-field__label" htmlFor="nc-label">Question</label>
            <input id="nc-label" className="admin-input" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="admin-field">
            <label className="admin-field__label" htmlFor="nc-help">Helper text (optional)</label>
            <textarea id="nc-help" className="admin-textarea" rows={2} value={help} onChange={(e) => setHelp(e.target.value)} />
          </div>

          <h2 className="admin-form__section" style={{ marginTop: 18 }}>Sizes</h2>
          <div className="admin-field__hint" style={{ marginTop: -10, marginBottom: 12 }}>
            Enter the real needle length in millimetres ({MIN_NEEDLE_MM} to {MAX_NEEDLE_MM}). It&rsquo;s used to draw
            the sizes to scale. 1/2 inch = 12.7 mm.
          </div>
          <div className="ih-needle-rows">
            {options.map((o, i) => (
              <div key={o.id} className="ih-needle-row">
                <input className="admin-input" aria-label="Size name" placeholder="e.g. 8 mm" value={o.label}
                  onChange={(e) => updateOption(i, { label: e.target.value })} />
                <input className="admin-input" aria-label="Length in mm" type="number" step="0.1"
                  min={MIN_NEEDLE_MM} max={MAX_NEEDLE_MM} value={o.lengthMm}
                  onChange={(e) => updateOption(i, { lengthMm: Number(e.target.value) })} />
                <input className="admin-input" aria-label="Short note" placeholder="Note (optional)" value={o.note ?? ""}
                  onChange={(e) => updateOption(i, { note: e.target.value })} />
                <button className="admin-icon-btn admin-icon-btn--danger" aria-label="Remove size" onClick={() => removeOption(i)}>✕</button>
              </div>
            ))}
          </div>
          {options.length < MAX_NEEDLE_OPTIONS && (
            <button className="editor-add-btn" onClick={addOption}>+ Add size</button>
          )}

          <h2 className="admin-form__section" style={{ marginTop: 18 }}>Real photo (optional)</h2>
          <div className="admin-field">
            <input type="file" accept="image/*" disabled={uploading}
              onChange={(e) => void handlePhoto(e.target.files?.[0])} />
            {uploading && <div className="admin-field__hint">Uploading…</div>}
            {photoUrl && (
              <button className="admin-btn admin-btn--ghost" style={{ marginTop: 8 }} onClick={() => setPhotoUrl("")}>
                Remove photo
              </button>
            )}
            <div className="admin-field__hint">A photo of the actual needles side by side, shown under the drawing.</div>
          </div>
        </div>

        <div className="admin-form__card">
          <h2 className="admin-form__section">Preview (what customers see)</h2>
          {preview.options.length > 0 ? (
            <NeedleChoicePicker config={preview} value={previewPick} onChange={setPreviewPick} />
          ) : (
            <div className="admin-field__hint">Add at least one size with a valid length.</div>
          )}
        </div>
      </div>
    </div>
  );
}
