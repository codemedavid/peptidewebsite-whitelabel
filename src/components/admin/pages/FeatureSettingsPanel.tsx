"use client";

// Super Admin → Upgrades: EVERY feature on the platform in one list.
//   • Add-ons (operator-grantable) can be sold on their own: set who they are
//     for (Retail only / Group buy only / Both) and a one-time price. Blank
//     price = not for sale. A store is only ever offered an add-on whose
//     audience matches how it sells (lib/features/unlock-offers audienceFits).
//   • Package features come with Starter / Business / Automated and can't be
//     bought one by one, so they are listed for reference only.

import { useMemo, useState, useTransition } from "react";
import { useAdminUI } from "@/components/admin/shell/AdminShell";
import {
  ALL_FEATURES,
  FEATURE_GROUPS,
  FEATURE_META,
  OPERATOR_GRANTABLE,
  PLAN_FEATURES,
  type FeatureKey,
} from "@/lib/features/catalog";
import {
  AUDIENCE_LABELS,
  FEATURE_AUDIENCES,
  audienceFor,
  type FeatureAudience,
  type UnlockSettings,
} from "@/lib/features/unlock-pricing";
import { saveUnlockSettingsAction, type UnlockTenantOption } from "@/actions/admin-upgrades";
import type { UnlockRollout } from "@/lib/features/unlock-pricing";

type Props = { initial: UnlockSettings; tenants: UnlockTenantOption[] };
type Filter = "all" | "addon" | "package" | FeatureAudience;

const PLAN_NAMES: Record<string, string> = { starter: "Starter", pro: "Business", enterprise: "Automated" };

function packagesFor(key: FeatureKey): string {
  const names = Object.entries(PLAN_FEATURES)
    .filter(([, keys]) => keys.includes(key))
    .map(([plan]) => PLAN_NAMES[plan] ?? plan);
  return names.length ? names.join(", ") : "None";
}

const toPesos = (cents: number | undefined) => (cents && cents > 0 ? String(cents / 100) : "");

export function FeatureSettingsPanel({ initial, tenants }: Props) {
  const { showToast } = useAdminUI();
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries([...OPERATOR_GRANTABLE].map((k) => [k, toPesos(initial.prices[k])])),
  );
  const [audience, setAudience] = useState<Record<string, FeatureAudience>>(() =>
    Object.fromEntries(ALL_FEATURES.map((k) => [k, audienceFor(initial.audience, k)])),
  );
  const [enabled, setEnabled] = useState(initial.enabled);
  const [rollout, setRollout] = useState<UnlockRollout>(initial.rollout);
  const [tenantIds, setTenantIds] = useState<string[]>(initial.tenantIds);
  const [visible, setVisible] = useState<Record<string, boolean>>(() =>
    Object.fromEntries([...OPERATOR_GRANTABLE].map((k) => [k, initial.visible[k] !== false])),
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [saving, startSaving] = useTransition();

  const groups = useMemo(
    () =>
      FEATURE_GROUPS.map((group) => ({
        group,
        keys: ALL_FEATURES.filter((k) => {
          if (FEATURE_META[k].group !== group) return false;
          const addon = OPERATOR_GRANTABLE.has(k);
          if (filter === "addon") return addon;
          if (filter === "package") return !addon;
          if (filter === "all") return true;
          return addon && audience[k] === filter;
        }),
      })).filter((g) => g.keys.length > 0),
    [filter, audience],
  );

  const addonCount = OPERATOR_GRANTABLE.size;

  function save() {
    const outPrices: UnlockSettings["prices"] = {};
    const outAudience: UnlockSettings["audience"] = {};
    const outVisible: UnlockSettings["visible"] = {};
    for (const key of OPERATOR_GRANTABLE) {
      outVisible[key] = visible[key];
      const pesos = Number(prices[key] || 0);
      outPrices[key] = Number.isFinite(pesos) && pesos > 0 ? Math.round(pesos * 100) : 0;
      outAudience[key] = audience[key];
    }
    startSaving(async () => {
      const res = await saveUnlockSettingsAction({ enabled, rollout, tenantIds, prices: outPrices, audience: outAudience, visible: outVisible });
      showToast("error" in res ? res.error : "Feature settings saved.");
    });
  }

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: `All (${ALL_FEATURES.length})` },
    { id: "addon", label: `Add-ons (${addonCount})` },
    { id: "package", label: `In packages (${ALL_FEATURES.length - addonCount})` },
    { id: "retail", label: "Retail only" },
    { id: "groupbuy", label: "Group buy only" },
    { id: "both", label: "Both" },
  ];

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <h3 className="card-title">All features</h3>
        <button className="btn btn-accent" disabled={saving} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
      <div className="card-body" style={{ padding: 0 }}>
        <p style={{ padding: "10px 14px", margin: 0, fontSize: 13 }}>
          Add-ons can be sold on their own. Choose who each one is for, its one-time price, and
          whether stores can see it. A feature is offered only when it is visible AND has a price. A retail store is never offered a group buy only feature, and a
          group buy only store is never offered a retail only feature. Package features come with
          a plan and are listed for reference.
        </p>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            margin: "0 14px 12px",
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid var(--line, #e5e5e5)",
            background: enabled ? "color-mix(in srgb, #16a34a 8%, transparent)" : "color-mix(in srgb, #888 8%, transparent)",
            cursor: "pointer",
          }}
        >
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span style={{ fontSize: 13 }}>
            <b>Show paid add-ons to stores</b>{" "}
            {enabled
              ? "is ON. Stores see locked cards, the Unlock Features page and the Live view sneak peek."
              : "is OFF. No store sees any paid add-on yet. Turn it on when you're ready, then press Save."}
          </span>
        </label>
        <RolloutPicker
          disabled={!enabled}
          rollout={rollout}
          onRollout={setRollout}
          tenants={tenants}
          selected={tenantIds}
          onSelected={setTenantIds}
        />
        <div role="group" aria-label="Filter features" style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 14px 10px" }}>
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`btn${filter === f.id ? " btn-accent" : ""}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Feature</th>
              <th>How stores get it</th>
              <th style={{ width: 170 }}>For</th>
              <th style={{ width: 140 }}>Price (₱)</th>
              <th style={{ width: 110 }}>Visible to stores</th>
            </tr>
          </thead>
          {groups.map(({ group, keys }) => (
            <tbody key={group}>
              <tr>
                <th colSpan={5} style={{ textAlign: "left", paddingTop: 14 }}>
                  {group} <span style={{ opacity: 0.6, fontWeight: 400 }}>({keys.length})</span>
                </th>
              </tr>
              {keys.map((key) => {
                const addon = OPERATOR_GRANTABLE.has(key);
                const meta = FEATURE_META[key];
                return (
                  <tr key={key}>
                    <td>
                      <b>{meta.label}</b>
                      <div style={{ fontSize: 12, opacity: 0.7 }}>{meta.description}</div>
                    </td>
                    <td>{addon ? <span className="badge badge-ok">Add-on</span> : `Package: ${packagesFor(key)}`}</td>
                    <td>
                      {addon ? (
                        <select
                          className="input"
                          aria-label={`${meta.label}: who it is for`}
                          value={audience[key]}
                          onChange={(e) => setAudience((a) => ({ ...a, [key]: e.target.value as FeatureAudience }))}
                        >
                          {FEATURE_AUDIENCES.map((a) => (
                            <option key={a} value={a}>
                              {AUDIENCE_LABELS[a]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span style={{ opacity: 0.6 }}>Comes with plan</span>
                      )}
                    </td>
                    <td>
                      {addon ? (
                        <input
                          className="input"
                          inputMode="decimal"
                          aria-label={`${meta.label} price in pesos`}
                          value={prices[key] ?? ""}
                          placeholder="Not for sale"
                          onChange={(e) => setPrices((p) => ({ ...p, [key]: e.target.value.replace(/[^\d.]/g, "") }))}
                        />
                      ) : null}
                    </td>
                    <td>
                      {addon ? (
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, opacity: enabled ? 1 : 0.5 }}>
                          <input
                            type="checkbox"
                            checked={visible[key] !== false}
                            aria-label={`Show ${meta.label} to stores`}
                            onChange={(e) => setVisible((v) => ({ ...v, [key]: e.target.checked }))}
                          />
                          {visible[key] !== false ? (prices[key] ? "On" : "On, needs a price") : "Hidden"}
                        </label>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

/** "All stores" or "Only selected stores" + a searchable checklist of stores. */
function RolloutPicker({
  disabled,
  rollout,
  onRollout,
  tenants,
  selected,
  onSelected,
}: {
  disabled: boolean;
  rollout: UnlockRollout;
  onRollout: (r: UnlockRollout) => void;
  tenants: UnlockTenantOption[];
  selected: string[];
  onSelected: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const chosen = new Set(selected);
  const q = query.trim().toLowerCase();
  const shown = q ? tenants.filter((t) => t.name.toLowerCase().includes(q) || t.slug.includes(q)) : tenants;
  const toggle = (id: string) => onSelected(chosen.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <fieldset disabled={disabled} style={{ margin: "0 14px 12px", padding: "10px 12px", border: "1px solid var(--line, #e5e5e5)", borderRadius: 10, opacity: disabled ? 0.55 : 1 }}>
      <legend style={{ fontSize: 13, fontWeight: 700, padding: "0 4px" }}>Which stores see paid add-ons</legend>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="radio" name="unlock-rollout" checked={rollout === "all"} onChange={() => onRollout("all")} />
          All stores
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="radio" name="unlock-rollout" checked={rollout === "selected"} onChange={() => onRollout("selected")} />
          Only the stores I pick ({selected.length} picked)
        </label>
      </div>
      {rollout === "selected" && (
        <div style={{ marginTop: 10 }}>
          <input
            className="input"
            placeholder="Search stores"
            aria-label="Search stores"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 8 }}
          />
          <div style={{ maxHeight: 240, overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 4 }}>
            {shown.map((t) => (
              <label key={t.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, padding: "4px 6px", borderRadius: 6, cursor: "pointer", background: chosen.has(t.id) ? "color-mix(in srgb, #16a34a 10%, transparent)" : undefined }}>
                <input type="checkbox" checked={chosen.has(t.id)} onChange={() => toggle(t.id)} />
                <span>
                  <b>{t.name}</b> <span className="mono" style={{ opacity: 0.6 }}>{t.slug}</span>
                </span>
              </label>
            ))}
            {shown.length === 0 && <span style={{ fontSize: 13, opacity: 0.6 }}>No store matches.</span>}
          </div>
          {selected.length === 0 && (
            <p style={{ fontSize: 12, margin: "8px 0 0", color: "#b45309" }}>
              No store picked yet, so no one sees paid add-ons.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
