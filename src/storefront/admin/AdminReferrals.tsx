"use client";

// Store admin → Referrals. The owner sets the program terms (what the friend
// gets, what the referrer earns, when), and sees every referral, each
// customer's open vouchers and store credit, with a manual credit adjustment.
// All rules and writes are server-side (actions/referrals.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Brand } from "../types";
import {
  adjustStoreCreditAction,
  getReferralAdminAction,
  saveReferralProgramAction,
  voidRewardVoucherAction,
  type ReferralAdminData,
} from "@/actions/referrals";
import {
  friendOfferText,
  referralProgramProblem,
  rewardOfferText,
  type ReferralProgram,
} from "@/lib/storefront/referrals";
import "./referrals.css";

type Filter = "all" | "pending" | "rewarded" | "void";
const STATUS_LABEL: Record<Exclude<Filter, "all">, string> = {
  pending: "Waiting",
  rewarded: "Rewarded",
  void: "Cancelled",
};

interface AdminReferralsProps {
  brand: Brand;
  onBack: () => void;
}

export function AdminReferrals({ brand, onBack }: AdminReferralsProps) {
  const currency = brand.currency || "₱";
  const [data, setData] = useState<ReferralAdminData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<ReferralProgram | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  // Only the newest load may write: a slow earlier one (or one that lands
  // after the page closed) is dropped.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoadError("");
    let res: Awaited<ReturnType<typeof getReferralAdminAction>>;
    try {
      res = await getReferralAdminAction();
    } catch {
      res = { error: "Couldn't load referrals. Check your connection and try again." };
    }
    if (seq !== loadSeq.current) return;
    if ("error" in res) {
      setLoadError(res.error);
      return;
    }
    setData(res.data);
    setDraft((d) => d ?? res.data.program);
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadSeq.current += 1;
    };
  }, [load]);

  const dirty = !!data && !!draft && JSON.stringify(draft) !== JSON.stringify(data.program);
  const problem = draft ? referralProgramProblem(draft) : null;

  const set = <K extends keyof ReferralProgram>(key: K, value: ReferralProgram[K]) => {
    setSaveMsg(null);
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  };

  /** `toggleOnly`: the on/off switch saves the program as last SAVED (plus the
   *  new on/off), never the unsaved edits in the form, which stay as a draft. */
  const save = async (next: ReferralProgram, toggleOnly = false) => {
    setSaving(true);
    setSaveMsg(null);
    const res = await saveReferralProgramAction(next).catch(() => ({ error: "Couldn't save. Please try again." }));
    setSaving(false);
    if ("error" in res) {
      setSaveMsg({ ok: false, text: res.error });
      return;
    }
    setDraft((d) => (toggleOnly && d ? { ...d, enabled: res.program.enabled } : res.program));
    setData((d) => (d ? { ...d, program: res.program } : d));
    const text = toggleOnly
      ? res.program.enabled ? "Referrals are on." : "Referrals are off."
      : res.program.enabled ? "Saved. Referrals are live." : "Saved.";
    setSaveMsg({ ok: true, text });
  };

  const rows = useMemo(
    () => (data?.referrals ?? []).filter((r) => filter === "all" || r.status === filter),
    [data, filter],
  );

  return (
    <div className="admin rf-page">
      <main className="admin__inner">
        <a
          className="admin-table__title-back"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            onBack();
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to Dashboard
        </a>

        <header className="rf-head">
          <div>
            <h1 className="rf-title">Referrals</h1>
            <p className="rf-sub">
              Your customers share their own code. New customers save on their first order, and the
              customer who shared earns a reward once that order is confirmed.
            </p>
          </div>
          {data && (
            <span className={`rf-pill ${data.program.enabled ? "rf-pill--on" : ""}`}>
              {data.program.enabled ? "Live" : "Off"}
            </span>
          )}
        </header>

        {loadError && (
          <div className="rf-alert rf-alert--error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="rf-btn rf-btn--ghost" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {!data && !loadError && <div className="rf-skeleton" aria-busy="true" aria-label="Loading referrals" />}

        {data && !data.accountsEnabled && (
          <p className="rf-alert" role="note">
            Customers need an account on your store to get a referral code, and customer accounts are
            off. Ask Pepweb to turn on Customer accounts for your store. App members already have accounts.
          </p>
        )}

        {data && draft && (
          <>
            <ProgramCard
              draft={draft}
              currency={currency}
              problem={problem}
              savedProblem={referralProgramProblem(data.program)}
              dirty={dirty}
              saving={saving}
              saveMsg={saveMsg}
              onSet={set}
              onSave={() => void save(draft)}
              onToggle={(on) => void save({ ...data.program, enabled: on }, true)}
            />

            <section className="rf-kpis" aria-label="Referral totals">
              <Kpi label="Referred orders" value={data.totals.referrals.toLocaleString()} />
              <Kpi label="Waiting to confirm" value={data.totals.pending.toLocaleString()} />
              <Kpi label="Rewards given" value={`${currency}${data.totals.rewardsIssued.toLocaleString()}`} hint={`${data.totals.rewarded} rewarded`} />
              <Kpi label="Friend discounts" value={`${currency}${data.totals.friendDiscounts.toLocaleString()}`} />
              <Kpi label="Credit customers hold" value={`${currency}${data.totals.outstandingCredit.toLocaleString()}`} />
            </section>

            <section className="rf-card" aria-labelledby="rf-list-h">
              <div className="rf-card__head">
                <h2 id="rf-list-h" className="rf-card__title">Referred orders</h2>
                <div className="rf-tabs" role="group" aria-label="Filter referrals">
                  {(["all", "pending", "rewarded", "void"] as Filter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={filter === f}
                      className={`rf-tab ${filter === f ? "is-on" : ""}`}
                      onClick={() => setFilter(f)}
                    >
                      {f === "all" ? "All" : STATUS_LABEL[f]}
                    </button>
                  ))}
                </div>
              </div>
              {rows.length === 0 ? (
                <p className="rf-empty">
                  {data.referrals.length === 0
                    ? "No referrals yet. Once a new customer orders with someone's code, it shows up here."
                    : "Nothing in this filter."}
                </p>
              ) : (
                <ul className="rf-list">
                  {rows.map((r) => (
                    <li key={r.id} className="rf-row">
                      <div className="rf-row__who">
                        <strong>{r.referrerName}</strong>
                        <span className="rf-muted">
                          referred {r.friendName || "a new customer"}
                          {r.orderNumber ? ` · order ${r.orderNumber}` : ""}
                        </span>
                      </div>
                      <div className="rf-row__money">
                        <span className="rf-muted">Friend saved {currency}{r.discountAmount.toLocaleString()}</span>
                        <span>
                          {r.rewardKind === "credit" ? "Credit" : "Voucher"} {currency}{r.rewardAmount.toLocaleString()}
                        </span>
                      </div>
                      <span className={`rf-status rf-status--${r.status}`}>{STATUS_LABEL[r.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <RewardsCard data={data} currency={currency} onChanged={() => void load()} />
          </>
        )}
      </main>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rf-kpi">
      <span className="rf-kpi__label">{label}</span>
      <strong className="rf-kpi__value">{value}</strong>
      {hint && <span className="rf-muted">{hint}</span>}
    </div>
  );
}

interface ProgramCardProps {
  draft: ReferralProgram;
  currency: string;
  problem: string | null;
  /** What's wrong with the SAVED program (the switch saves that, not the draft). */
  savedProblem: string | null;
  dirty: boolean;
  saving: boolean;
  saveMsg: { ok: boolean; text: string } | null;
  onSet: <K extends keyof ReferralProgram>(key: K, value: ReferralProgram[K]) => void;
  onSave: () => void;
  onToggle: (on: boolean) => void;
}

function ProgramCard({ draft, currency, problem, savedProblem, dirty, saving, saveMsg, onSet, onSave, onToggle }: ProgramCardProps) {
  return (
    <section className="rf-card rf-program" aria-labelledby="rf-prog-h">
      <div className="rf-card__head">
        <h2 id="rf-prog-h" className="rf-card__title">Program</h2>
        <label className="rf-switch">
          <input
            type="checkbox"
            checked={draft.enabled}
            disabled={saving || (!draft.enabled && !!savedProblem)}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span className="rf-switch__track" aria-hidden="true" />
          <span>{draft.enabled ? "Referrals on" : "Referrals off"}</span>
        </label>
      </div>

      <div className="rf-grid">
        <fieldset className="rf-field">
          <legend>New customer gets</legend>
          <Segmented
            value={draft.friendType}
            options={[
              { value: "fixed", label: `${currency} off` },
              { value: "percent", label: "% off" },
            ]}
            label="New customer discount type"
            onChange={(v) => onSet("friendType", v as ReferralProgram["friendType"])}
          />
          <label className="rf-input">
            <span>{draft.friendType === "percent" ? "Percent off" : `Amount off (${currency})`}</span>
            <NumField value={draft.friendValue} max={draft.friendType === "percent" ? 100 : undefined}
              onChange={(n) => onSet("friendValue", n)} />
          </label>
          <label className="rf-input">
            <span>Minimum order ({currency}, 0 = none)</span>
            <NumField value={draft.friendMinPurchase} onChange={(n) => onSet("friendMinPurchase", n)} />
          </label>
        </fieldset>

        <fieldset className="rf-field">
          <legend>Customer who shared gets</legend>
          <Segmented
            value={draft.rewardKind}
            options={[
              { value: "voucher", label: "Voucher" },
              { value: "credit", label: "Store credit" },
            ]}
            label="Reward type"
            onChange={(v) => onSet("rewardKind", v as ReferralProgram["rewardKind"])}
          />
          <label className="rf-input">
            <span>Reward amount ({currency})</span>
            <NumField value={draft.rewardAmount} onChange={(n) => onSet("rewardAmount", n)} />
          </label>
          {draft.rewardKind === "voucher" ? (
            <label className="rf-input">
              <span>Voucher minimum order ({currency}, 0 = none)</span>
              <NumField value={draft.voucherMinPurchase} onChange={(n) => onSet("voucherMinPurchase", n)} />
            </label>
          ) : (
            <p className="rf-help">Credit adds up and is spent at checkout with the code STORE-CREDIT.</p>
          )}
        </fieldset>

        <fieldset className="rf-field">
          <legend>Reward is given when</legend>
          <Segmented
            value={draft.rewardOn}
            options={[
              { value: "confirmed", label: "Order confirmed" },
              { value: "delivered", label: "Order delivered" },
            ]}
            label="When the reward is given"
            onChange={(v) => onSet("rewardOn", v as ReferralProgram["rewardOn"])}
          />
          <p className="rf-help">Cancelled orders never earn a reward.</p>
        </fieldset>
      </div>

      <p className="rf-preview">
        New customers get <strong>{friendOfferText(draft, currency)}</strong> their first order
        {draft.friendMinPurchase > 0 ? ` of ${currency}${draft.friendMinPurchase.toLocaleString()} or more` : ""}.
        The customer who shared earns <strong>{rewardOfferText(draft, currency)}</strong>.
      </p>

      <div className="rf-actions">
        {problem && <span className="rf-error">{problem}</span>}
        {saveMsg && (
          <span className={saveMsg.ok ? "rf-ok" : "rf-error"} role="status">
            {saveMsg.text}
          </span>
        )}
        <button type="button" className="rf-btn" disabled={!dirty || saving || (draft.enabled && !!problem)} onClick={onSave}>
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </section>
  );
}

/**
 * A whole-number field that lets the owner clear it and type freely: the
 * text is local, only valid numbers reach the program (clamped to 0..max),
 * and leaving the field shows the value actually kept.
 */
function NumField({ value, max, onChange }: { value: number; max?: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((t) => (Number(t) === value && t.trim() !== "" ? t : String(value)));
  }, [value]);
  return (
    <input
      className="admin-input"
      inputMode="numeric"
      type="number"
      min={0}
      max={max}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(n)) {
          onChange(Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(n))));
        }
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

/** Pick-one buttons. Each is a toggle (aria-pressed) in a named group, so the
 *  usual Tab + Space/Enter works without a half-built radio widget. */
function Segmented({
  value,
  options,
  label,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="rf-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          className={`rf-seg__btn ${value === o.value ? "is-on" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function RewardsCard({ data, currency, onChanged }: { data: ReferralAdminData; currency: string; onChanged: () => void }) {
  const [customerId, setCustomerId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const adjust = async (sign: 1 | -1) => {
    setBusy(true);
    setMsg(null);
    const res = await adjustStoreCreditAction({ customerId, amount: sign * Math.abs(Number(amount) || 0), note }).catch(
      () => ({ error: "Couldn't update the credit. Please try again." }),
    );
    setBusy(false);
    if ("error" in res) {
      setMsg({ ok: false, text: res.error });
      return;
    }
    setAmount("");
    setNote("");
    setMsg({ ok: true, text: sign > 0 ? "Credit added." : "Credit removed." });
    onChanged();
  };

  const removeVoucher = async (id: string) => {
    if (!window.confirm("Remove this voucher? The customer won't be able to use it.")) return;
    setRemoving(id);
    const res = await voidRewardVoucherAction(id).catch(() => ({ error: "Couldn't remove the voucher. Please try again." }));
    setRemoving(null);
    if ("error" in res) setMsg({ ok: false, text: res.error });
    else onChanged();
  };

  return (
    <section className="rf-card" aria-labelledby="rf-rewards-h">
      <div className="rf-card__head">
        <h2 id="rf-rewards-h" className="rf-card__title">Customer rewards</h2>
      </div>
      {data.holders.length === 0 ? (
        <p className="rf-empty">No customer has unused vouchers or store credit right now.</p>
      ) : (
        <ul className="rf-list">
          {data.holders.map((h) => (
            <li key={h.customerId} className="rf-row rf-row--holder">
              <div className="rf-row__who">
                <strong>{h.name}</strong>
                <span className="rf-muted">{h.email}</span>
              </div>
              <div className="rf-chips">
                {h.creditBalance > 0 && (
                  <span className="rf-chip rf-chip--credit">Credit {currency}{h.creditBalance.toLocaleString()}</span>
                )}
                {h.openVouchers.map((v) => (
                  <span key={v.id} className="rf-chip">
                    {v.code} · {currency}{v.amount.toLocaleString()}
                    <button type="button" className="rf-chip__x" aria-label={`Remove voucher ${v.code}`}
                      disabled={removing !== null} onClick={() => void removeVoucher(v.id)}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* The credit adjuster is the owner's (the server only sends them the
          customer list); staff see rewards but can't mint credit. */}
      {data.customers.length > 0 && (
      <form
        className="rf-adjust"
        onSubmit={(e) => {
          e.preventDefault();
          void adjust(1);
        }}
      >
        <h3 className="rf-adjust__title">Adjust store credit</h3>
        <select className="admin-input" value={customerId} aria-label="Customer"
          onChange={(e) => {
            setCustomerId(e.target.value);
            setMsg(null);
          }}>
          <option value="">Choose a customer…</option>
          {data.customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.email})
            </option>
          ))}
        </select>
        <input className="admin-input" type="number" min={1} inputMode="numeric" placeholder={`Amount (${currency})`}
          value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount" />
        <input className="admin-input" maxLength={200} placeholder="Note (optional)" value={note}
          onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        <div className="rf-actions">
          {msg && <span className={msg.ok ? "rf-ok" : "rf-error"} role="status">{msg.text}</span>}
          <button type="button" className="rf-btn rf-btn--ghost" disabled={busy || !customerId || !amount} onClick={() => void adjust(-1)}>
            Remove credit
          </button>
          <button type="submit" className="rf-btn" disabled={busy || !customerId || !amount}>
            Add credit
          </button>
        </div>
      </form>
      )}
      {msg && data.customers.length === 0 && <span className={msg.ok ? "rf-ok" : "rf-error"} role="status">{msg.text}</span>}
    </section>
  );
}
