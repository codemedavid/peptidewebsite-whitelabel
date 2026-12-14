"use client";

// Store admin → Raffle, working panels in the app-dashboard look: the winner
// draw (winners as trophy rows) and the entries list (avatar rows with
// In the draw / To confirm chips, like the app's order cards).

import { useMemo, useState } from "react";

import { drawRaffleWinnerAction } from "@/actions/raffle";
import { rafflePhase, type RafflePromo } from "@/lib/storefront/raffle";
import type { RaffleDraw, RaffleEntry } from "@/lib/storefront/raffle-draw";
import { RaffleIcon, SectionLabel } from "./RaffleOverview";

const FAILED = "Couldn't reach the store. Please try again.";

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

// ── Draw ──────────────────────────────────────────────────────────────────────

type DrawPanelProps = {
  promo: RafflePromo;
  draws: RaffleDraw[];
  ticketsInDraw: number;
  onDrawn: () => Promise<void>;
};

export function DrawPanel({ promo, draws, ticketsInDraw, onDrawn }: DrawPanelProps) {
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
    setMsg({ ok: true, text: `${res.draw.winnerName} (${res.draw.orderNumber}) won with ticket #${res.draw.ticketNo} of ${res.draw.totalTickets}.` });
    await onDrawn();
  };

  if (!promo.id || promo.prizes.length === 0) return null;
  return (
    <section id="rfl-draw" className="rfl-block" aria-labelledby="rfl-draw-h">
      <SectionLabel id="rfl-draw-h" title="Pick a winner">Draw</SectionLabel>
      <div className="rfl-panel">
        {live && (
          <p className="rfl-note">
            <RaffleIcon name="alert" size={16} /> The raffle is still running. Drawing now leaves out tickets that come in later.
          </p>
        )}
        <div className="rfl-draw__row">
          <label className="rf-input">
            <span>Prize</span>
            <select className="admin-input" value={prizeId} onChange={(e) => setPrizeId(e.target.value)}>
              {promo.prizes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button type="button" className="rf-btn rfl-draw__btn" disabled={busy || ticketsInDraw === 0} onClick={() => void draw()}>
            <RaffleIcon name="trophy" size={16} /> {busy ? "Drawing…" : "Draw a winner"}
          </button>
        </div>
        <p className="rfl-muted">
          {ticketsInDraw === 0
            ? "No confirmed tickets yet. Confirm orders to put their tickets in the draw."
            : `${ticketsInDraw.toLocaleString()} confirmed tickets, each with an equal chance. A customer who already won is skipped for the next prize.`}
        </p>
        {msg && <p className={msg.ok ? "rfl-winner" : "rf-error"} role="status">{msg.text}</p>}
        {draws.length > 0 && (
          <ol className="rfl-rows" aria-label="Winners">
            {[...draws].reverse().map((d) => (
              <li key={d.id} className="rfl-row">
                <span className="rfl-row__avatar rfl-row__avatar--gold"><RaffleIcon name="trophy" size={18} /></span>
                <span className="rfl-row__who">
                  <strong>{d.winnerName}</strong>
                  <small>{d.prizeName} · {d.orderNumber}</small>
                </span>
                <span className="rfl-row__fig">
                  <strong>#{d.ticketNo}</strong>
                  <small><time dateTime={d.at}>{formatWhen(d.at)}</time></small>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

// ── Entries ───────────────────────────────────────────────────────────────────

type EntryFilter = "all" | "counted" | "pending";

const FILTERS: { id: EntryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "counted", label: "In the draw" },
  { id: "pending", label: "To confirm" },
];

function ticketNumbers(e: RaffleEntry): string {
  return e.firstTicket === e.lastTicket ? `#${e.firstTicket}` : `#${e.firstTicket}–${e.lastTicket}`;
}

type EntriesPanelProps = {
  entries: RaffleEntry[];
  exporting: boolean;
  exportError: string;
  onExport: () => void;
};

export function EntriesPanel({ entries, exporting, exportError, onExport }: EntriesPanelProps) {
  const [filter, setFilter] = useState<EntryFilter>("all");
  const counts = useMemo(
    () => ({ all: entries.length, counted: entries.filter((e) => e.counted).length, pending: entries.filter((e) => !e.counted).length }),
    [entries],
  );
  const shown = useMemo(
    () => [...entries].reverse().filter((e) => (filter === "all" ? true : filter === "counted" ? e.counted : !e.counted)),
    [entries, filter],
  );

  return (
    <section id="rfl-entries" className="rfl-block" aria-labelledby="rfl-entries-h">
      <div className="rfl-block__head">
        <SectionLabel id="rfl-entries-h" title={`${entries.length.toLocaleString()} ${entries.length === 1 ? "order" : "orders"}`}>Entries</SectionLabel>
        <button type="button" className="rfl-link" disabled={exporting || entries.length === 0} onClick={onExport}>
          <RaffleIcon name="download" size={15} /> {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>
      {exportError && <p className="rf-error" role="alert">{exportError}</p>}
      {entries.length > 0 && (
        <div className="rfl-chips" role="group" aria-label="Filter entries">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className="rfl-chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label} <span>{counts[f.id]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rfl-panel rfl-panel--flush">
        {entries.length === 0 ? (
          <p className="rfl-empty">
            <RaffleIcon name="ticket" size={22} />
            No entries yet. Orders that earn or buy tickets show up here.
          </p>
        ) : shown.length === 0 ? (
          <p className="rfl-empty">Nothing here for this filter.</p>
        ) : (
          <ul className="rfl-rows">
            {shown.map((e) => (
              <li key={e.orderId} className="rfl-row" data-pending={e.counted ? undefined : ""}>
                <span className="rfl-row__avatar" aria-hidden="true">{initials(e.customerName || "Guest")}</span>
                <span className="rfl-row__who">
                  <strong>{e.customerName || "Guest"}</strong>
                  <small>{e.orderNumber} · {e.earned} free · {e.bought} bought</small>
                </span>
                <span className="rfl-row__fig">
                  <strong>{e.tickets} {e.tickets === 1 ? "ticket" : "tickets"}</strong>
                  {e.counted ? <small>{ticketNumbers(e)}</small> : <span className="rfl-tag">To confirm</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
