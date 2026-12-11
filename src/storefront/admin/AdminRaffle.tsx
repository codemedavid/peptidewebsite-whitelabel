"use client";

// Store admin → Raffle: settings, ticket totals, the winner draw and the
// entries list + CSV export. Gated on FEATURES.STORE_RAFFLE (visibility.ts);
// every action re-checks it server-side (actions/raffle.ts).

import { useCallback, useEffect, useRef, useState } from "react";

import {
  drawRaffleWinnerAction,
  exportRaffleEntriesAction,
  getRaffleAdminAction,
  saveRaffleAction,
  type RaffleAdminData,
} from "@/actions/raffle";
import { rafflePhase, raffleProblem, type RafflePhase, type RafflePromo } from "@/lib/storefront/raffle";
import type { RaffleDraw, RaffleEntry } from "@/lib/storefront/raffle-draw";
import type { Brand } from "../types";
import { RaffleSettingsCard } from "./RaffleSettingsCard";
import "./referrals.css";
import "./raffle-admin.css";

type Props = { brand: Brand; onBack: () => void };

const PHASE_LABEL: Record<RafflePhase, string> = {
  off: "Off",
  upcoming: "Starts soon",
  live: "Live",
  ended: "Ended",
};

const FAILED = "Couldn't reach the store. Please try again.";

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function downloadCsv(csv: string, name: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminRaffle({ brand, onBack }: Props) {
  const currency = brand.currency || "₱";
  const [data, setData] = useState<RaffleAdminData | null>(null);
  const [draft, setDraft] = useState<RafflePromo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoadError("");
    const res = await getRaffleAdminAction().catch(() => ({ error: FAILED }));
    if (seq !== loadSeq.current) return;
    if ("error" in res) {
      setLoadError(res.error);
      return;
    }
    setData(res.data);
    setDraft(res.data.promo);
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadSeq.current += 1;
    };
  }, [load]);

  const save = async (startNew = false) => {
    if (!draft) return;
    setSaving(true);
    setSaveMsg(null);
    const res = await saveRaffleAction(draft, { startNew }).catch(() => ({ error: FAILED }));
    setSaving(false);
    if ("error" in res) {
      setSaveMsg({ ok: false, text: res.error });
      return;
    }
    setSaveMsg({ ok: true, text: startNew ? "New raffle started." : "Raffle saved." });
    await load();
  };

  const dirty = !!data && !!draft && JSON.stringify(draft) !== JSON.stringify(data.promo);
  const phase = data ? rafflePhase(data.promo, true) : "off";

  return (
    <div className="admin rf-page rfl-page">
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
            <h1 className="rf-title">Raffle</h1>
            <p className="rf-sub">
              Customers earn a ticket for every amount they spend and can buy extra slots. Tickets count
              once you confirm the order. Draw winners here when the raffle ends.
            </p>
          </div>
          {data && <span className={`rf-pill ${phase === "live" ? "rf-pill--on" : ""}`}>{PHASE_LABEL[phase]}</span>}
        </header>

        {loadError && (
          <div className="rf-alert rf-alert--error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="rf-btn rf-btn--ghost" onClick={() => void load()}>Try again</button>
          </div>
        )}
        {!data && !loadError && <div className="rf-skeleton" aria-busy="true" aria-label="Loading raffle" />}

        {data && draft && (
          <>
            <RaffleSettingsCard
              draft={draft}
              currency={currency}
              problem={raffleProblem(draft)}
              dirty={dirty}
              saving={saving}
              saveMsg={saveMsg}
              onChange={(next) => {
                setSaveMsg(null);
                setDraft(next);
              }}
              onSave={() => void save()}
            />

            <section className="rf-kpis" aria-label="Raffle totals">
              <Kpi label="Tickets in the draw" value={data.totals.counted.toLocaleString()} />
              <Kpi label="Waiting for confirmation" value={data.totals.pending.toLocaleString()} />
              <Kpi label="Customers" value={data.totals.buyers.toLocaleString()} />
              {data.promo.totalSlots > 0 && (
                <Kpi
                  label="Slots filled"
                  value={`${(data.totals.counted + data.totals.pending).toLocaleString()} / ${data.promo.totalSlots.toLocaleString()}`}
                />
              )}
            </section>

            <DrawPanel promo={data.promo} draws={data.draws} ticketsInDraw={data.totals.counted} onDrawn={load} />
            <EntriesPanel entries={data.entries} title={data.promo.title} />

            {phase === "ended" && (
              <p className="rf-muted rfl-new">
                Planning another raffle?{" "}
                <button type="button" className="rf-btn rf-btn--ghost" disabled={saving || !draft.enabled} onClick={() => void save(true)}>
                  Start a new raffle with these settings
                </button>{" "}
                New entries start from zero. This raffle&apos;s winners stay in your records.
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rf-kpi">
      <span className="rf-kpi__label">{label}</span>
      <strong className="rf-kpi__value">{value}</strong>
    </div>
  );
}

type DrawPanelProps = {
  promo: RafflePromo;
  draws: RaffleDraw[];
  ticketsInDraw: number;
  onDrawn: () => Promise<void>;
};

function DrawPanel({ promo, draws, ticketsInDraw, onDrawn }: DrawPanelProps) {
  const [prizeId, setPrizeId] = useState(promo.prizes[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const live = rafflePhase(promo, true) === "live";

  const draw = async () => {
    setBusy(true);
    setMsg(null);
    const res = await drawRaffleWinnerAction(prizeId).catch(() => ({ error: FAILED }));
    setBusy(false);
    if ("error" in res) {
      setMsg({ ok: false, text: res.error });
      return;
    }
    setMsg({ ok: true, text: `Winner: ${res.draw.winnerName} (${res.draw.orderNumber}), ticket #${res.draw.ticketNo} of ${res.draw.totalTickets}.` });
    await onDrawn();
  };

  if (!promo.id || promo.prizes.length === 0) return null;
  return (
    <section className="rf-card rfl-draw" aria-labelledby="rfl-draw-h">
      <div className="rf-card__head">
        <h2 id="rfl-draw-h" className="rf-card__title">Draw a winner</h2>
      </div>
      {live && <p className="rf-alert" role="note">The raffle is still running. Drawing now leaves out tickets that come in later.</p>}
      <div className="rfl-draw__row">
        <label className="rf-input">
          <span>Prize</span>
          <select className="admin-input" value={prizeId} onChange={(e) => setPrizeId(e.target.value)}>
            {promo.prizes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <button type="button" className="rf-btn rfl-draw__btn" disabled={busy || ticketsInDraw === 0} onClick={() => void draw()}>
          {busy ? "Drawing…" : "Draw a winner"}
        </button>
      </div>
      <p className="rf-muted">Each confirmed ticket has an equal chance. A customer who already won is skipped for the next prize.</p>
      {msg && <p className={msg.ok ? "rf-ok rfl-winner" : "rf-error"} role="status">{msg.text}</p>}
      {draws.length > 0 && (
        <ol className="rfl-draws">
          {[...draws].reverse().map((d) => (
            <li key={d.id}>
              <strong>{d.prizeName}</strong>
              <span>{d.winnerName} · {d.orderNumber} · ticket #{d.ticketNo} of {d.totalTickets}</span>
              <time dateTime={d.at}>{formatWhen(d.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ticketNumbers(e: RaffleEntry): string {
  return e.firstTicket === e.lastTicket ? `#${e.firstTicket}` : `#${e.firstTicket} to #${e.lastTicket}`;
}

function EntriesPanel({ entries, title }: { entries: RaffleEntry[]; title: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const exportCsv = async () => {
    setBusy(true);
    setError("");
    const res = await exportRaffleEntriesAction().catch(() => ({ error: FAILED }));
    setBusy(false);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "raffle";
    downloadCsv(res.csv, `${slug}-entries.csv`);
  };

  return (
    <section className="rf-card" aria-labelledby="rfl-entries-h">
      <div className="rf-card__head">
        <h2 id="rfl-entries-h" className="rf-card__title">Entries</h2>
        <button type="button" className="rf-btn rf-btn--ghost" disabled={busy || entries.length === 0} onClick={() => void exportCsv()}>
          {busy ? "Exporting…" : "Export CSV"}
        </button>
      </div>
      {error && <p className="rf-error" role="alert">{error}</p>}
      {entries.length === 0 ? (
        <p className="rf-empty">No entries yet. Orders that earn or buy tickets show up here.</p>
      ) : (
        <div className="rfl-table-wrap">
          <table className="rfl-table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Customer</th>
                <th scope="col">Tickets</th>
                <th scope="col">Numbers</th>
              </tr>
            </thead>
            <tbody>
              {[...entries].reverse().map((e) => (
                <tr key={e.orderId} className={e.counted ? "" : "is-pending"}>
                  <td>{e.orderNumber}</td>
                  <td>{e.customerName || "Guest"}</td>
                  <td>
                    {e.tickets}
                    <small>{e.earned} earned · {e.bought} bought</small>
                  </td>
                  <td>
                    {e.counted ? ticketNumbers(e) : <span className="rf-status rf-status--pending">Waiting for confirmation</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
