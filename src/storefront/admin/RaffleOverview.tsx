"use client";

// Store admin → Raffle, top half: the app-dashboard look (PepWorld admin Home)
// on the website. Header with the phase as the italic word, a dark "band" hero
// with the slot meter + mini stats, "To do" tiles that go green when something
// waits, and a quick-action row. Presentational only: AdminRaffle owns data.

import type { ReactNode } from "react";

import { type RafflePhase, type RafflePromo } from "@/lib/storefront/raffle";
import type { RaffleDraw, RaffleEntry } from "@/lib/storefront/raffle-draw";

export type RaffleTotalsView = { counted: number; pending: number; buyers: number };
export type RaffleJump = "draw" | "entries" | "settings";

const DAY_MS = 86_400_000;
/** "Slots left" turns amber at or below this share of the total. */
const LOW_SLOTS_SHARE = 0.1;

const PHASE_WORD: Record<RafflePhase, string> = {
  off: "off",
  upcoming: "starting soon",
  live: "live",
  ended: "ended",
};

// ── Icons (24px line set, stroke = currentColor) ─────────────────────────────

const ICONS = {
  ticket: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  trophy: (
    <>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </>
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  download: <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  store: <path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6M3 9h18" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </>
  ),
  check: <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" />,
} as const;

export type RaffleIconName = keyof typeof ICONS;

export function RaffleIcon({ name, size = 18 }: { name: RaffleIconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function shortDate(iso: string, withYear: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}

/** "Dec 11 – Feb 1, 2027 · 52 days left" (or starts in / ended). */
function windowLine(promo: RafflePromo, phase: RafflePhase, now: number): string {
  if (!promo.startsAt || !promo.endsAt) return "No dates set yet";
  const range = `${shortDate(promo.startsAt, false)} – ${shortDate(promo.endsAt, true)}`;
  const start = Date.parse(promo.startsAt);
  const end = Date.parse(promo.endsAt);
  if (phase === "upcoming") {
    const days = Math.max(1, Math.ceil((start - now) / DAY_MS));
    return `${range} · starts in ${days} day${days === 1 ? "" : "s"}`;
  }
  if (phase === "live") {
    const days = Math.ceil((end - now) / DAY_MS);
    return `${range} · ${days <= 1 ? "last day" : `${days} days left`}`;
  }
  return range;
}

/** Prizes that already have a winner (a prize is drawn once). */
export function prizesDrawn(promo: RafflePromo, draws: RaffleDraw[]): number {
  const drawn = new Set(draws.map((d) => d.prizeId));
  return promo.prizes.filter((p) => drawn.has(p.id)).length;
}

// ── Header ────────────────────────────────────────────────────────────────────

export function RaffleHeader({ promo, phase }: { promo: RafflePromo; phase: RafflePhase }) {
  return (
    <header className="rfl-head">
      <div>
        <p className="rfl-head__eyebrow">Raffle promo</p>
        <h1 className="rfl-head__title">
          {promo.title || "Raffle"}, <em>{PHASE_WORD[phase]}</em>
        </h1>
      </div>
      <span className="rfl-status" data-phase={phase}>
        <span className="rfl-status__dot" aria-hidden="true" />
        {phase === "live" ? "Live now" : PHASE_WORD[phase].replace(/^\w/, (c) => c.toUpperCase())}
      </span>
    </header>
  );
}

// ── Hero band ─────────────────────────────────────────────────────────────────

type HeroProps = {
  promo: RafflePromo;
  phase: RafflePhase;
  totals: RaffleTotalsView;
  draws: RaffleDraw[];
  now: number;
};

export function RaffleHero({ promo, phase, totals, draws, now }: HeroProps) {
  const capped = promo.totalSlots > 0;
  const filled = totals.counted + totals.pending;
  const share = capped ? Math.min(1, filled / promo.totalSlots) : 0;
  const left = capped ? Math.max(0, promo.totalSlots - filled) : 0;
  return (
    <section className="rfl-hero" aria-label="Raffle at a glance">
      <p className="rfl-hero__overline">{capped ? "Slots filled" : "Tickets in the draw"}</p>
      <p className="rfl-hero__number">
        {(capped ? filled : totals.counted).toLocaleString()}
        {capped && <span> / {promo.totalSlots.toLocaleString()}</span>}
      </p>
      {capped && (
        <div className="rfl-hero__meter" role="progressbar" aria-label="Slots filled" aria-valuemin={0} aria-valuemax={promo.totalSlots} aria-valuenow={filled}>
          <span style={{ transform: `scaleX(${share})` }} />
        </div>
      )}
      <p className="rfl-hero__caption">
        {capped && <>{left === 0 ? "All slots taken" : `${left.toLocaleString()} slots left`} · </>}
        {windowLine(promo, phase, now)}
      </p>
      <dl className="rfl-hero__mini">
        <Mini label="In the draw" value={totals.counted.toLocaleString()} />
        <Mini label="To confirm" value={totals.pending.toLocaleString()} />
        <Mini label="Customers" value={totals.buyers.toLocaleString()} />
        <Mini label="Winners" value={`${prizesDrawn(promo, draws)} / ${promo.prizes.length}`} />
      </dl>
    </section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// ── To do ─────────────────────────────────────────────────────────────────────

type Tone = "hot" | "warn" | "calm";

function TodoTile({ icon, label, value, tone, onClick }: { icon: RaffleIconName; label: string; value: string; tone: Tone; onClick: () => void }) {
  return (
    <button type="button" className="rfl-todo" data-tone={tone} onClick={onClick} aria-label={`${value} ${label}`}>
      <span className="rfl-todo__top">
        <RaffleIcon name={icon} size={16} />
        {tone === "hot" && <span className="rfl-todo__dot" aria-hidden="true" />}
      </span>
      <span className="rfl-todo__value">{value}</span>
      <span className="rfl-todo__label">{label}</span>
    </button>
  );
}

type TodoProps = {
  promo: RafflePromo;
  phase: RafflePhase;
  totals: RaffleTotalsView;
  entries: RaffleEntry[];
  draws: RaffleDraw[];
  onOpenOrders: () => void;
  onJump: (to: RaffleJump) => void;
};

export function RaffleTodo({ promo, phase, totals, entries, draws, onOpenOrders, onJump }: TodoProps) {
  const toConfirm = entries.filter((e) => !e.counted).length;
  const capped = promo.totalSlots > 0;
  const left = capped ? Math.max(0, promo.totalSlots - totals.counted - totals.pending) : 0;
  const lowSlots = capped && left <= Math.ceil(promo.totalSlots * LOW_SLOTS_SHARE);
  const toDraw = promo.prizes.length - prizesDrawn(promo, draws);
  const drawDue = phase === "ended" && toDraw > 0;
  const allClear = toConfirm === 0 && !drawDue && !lowSlots;
  return (
    <section aria-labelledby="rfl-todo-h">
      <SectionLabel id="rfl-todo-h">To do</SectionLabel>
      <div className="rfl-todos">
        <TodoTile icon="clock" label="Orders to confirm" value={String(toConfirm)} tone={toConfirm > 0 ? "hot" : "calm"} onClick={onOpenOrders} />
        <TodoTile
          icon="ticket"
          label={capped ? "Slots left" : "No slot limit"}
          value={capped ? left.toLocaleString() : "∞"}
          tone={lowSlots ? "warn" : "calm"}
          onClick={() => onJump("settings")}
        />
        <TodoTile icon="trophy" label="Winners to draw" value={String(toDraw)} tone={drawDue ? "hot" : "calm"} onClick={() => onJump("draw")} />
      </div>
      {allClear && (
        <p className="rfl-clear">
          <RaffleIcon name="check" size={16} /> All caught up. Nothing waiting on you
        </p>
      )}
    </section>
  );
}

// ── Quick actions ─────────────────────────────────────────────────────────────

function QuickAction({ icon, label, onClick, disabled }: { icon: RaffleIconName; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="rfl-quick" onClick={onClick} disabled={disabled}>
      <span className="rfl-quick__icon">
        <RaffleIcon name={icon} size={22} />
      </span>
      <span className="rfl-quick__label">{label}</span>
    </button>
  );
}

export function RaffleQuickActions({ onJump, onExport, exporting, hasEntries }: { onJump: (to: RaffleJump) => void; onExport: () => void; exporting: boolean; hasEntries: boolean }) {
  return (
    <nav className="rfl-quicks" aria-label="Raffle shortcuts">
      <QuickAction icon="trophy" label="Draw" onClick={() => onJump("draw")} />
      <QuickAction icon="list" label="Entries" onClick={() => onJump("entries")} />
      <QuickAction icon="download" label={exporting ? "Exporting…" : "Export"} onClick={onExport} disabled={exporting || !hasEntries} />
      <QuickAction icon="sliders" label="Settings" onClick={() => onJump("settings")} />
      <QuickAction icon="store" label="View store" onClick={() => window.open("/", "_blank", "noopener,noreferrer")} />
    </nav>
  );
}

// ── Section label (the app's overline SectionHeader) ─────────────────────────

export function SectionLabel({ id, children, title }: { id?: string; children: ReactNode; title?: string }) {
  return (
    <div className="rfl-section">
      <h2 id={id} className="rfl-section__eyebrow">{children}</h2>
      {title && <p className="rfl-section__title">{title}</p>}
    </div>
  );
}
