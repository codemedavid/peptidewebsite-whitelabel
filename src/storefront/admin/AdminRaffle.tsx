"use client";

// Store admin → Raffle, laid out like the PepWorld app's admin Home: header,
// dark hero band (slots + mini stats), "To do" tiles, quick actions, then the
// Draw / Entries / Settings sections. Gated on FEATURES.STORE_RAFFLE
// (visibility.ts); every action re-checks it server-side (actions/raffle.ts).

import { useCallback, useEffect, useRef, useState } from "react";

import {
  exportRaffleEntriesAction,
  getRaffleAdminAction,
  saveRaffleAction,
  type RaffleAdminData,
} from "@/actions/raffle";
import { rafflePhase, raffleProblem, type RafflePromo } from "@/lib/storefront/raffle";
import type { Brand } from "../types";
import { DrawPanel, EntriesPanel } from "./RaffleAdminPanels";
import { RaffleHeader, RaffleHero, RaffleQuickActions, RaffleTodo, SectionLabel, type RaffleJump } from "./RaffleOverview";
import { RaffleSettingsCard } from "./RaffleSettingsCard";
import "./referrals.css";
import "./raffle-admin.css";

type Props = {
  brand: Brand;
  onBack: () => void;
  /** Opens the Orders screen (the "Orders to confirm" tile). */
  onOpenOrders?: () => void;
};

const FAILED = "Couldn't reach the store. Please try again.";

const JUMP_TARGET: Record<RaffleJump, string> = {
  draw: "rfl-draw",
  entries: "rfl-entries",
  settings: "rfl-settings",
};

function downloadCsv(csv: string, name: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function jumpTo(to: RaffleJump): void {
  const el = document.getElementById(JUMP_TARGET[to]);
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

export function AdminRaffle({ brand, onBack, onOpenOrders }: Props) {
  const currency = brand.currency || "₱";
  const [data, setData] = useState<RaffleAdminData | null>(null);
  const [draft, setDraft] = useState<RafflePromo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  /** Page clock for "days left": set on load, so renders stay pure. */
  const [now, setNow] = useState(0);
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
    setNow(Date.now());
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

  const exportCsv = async () => {
    if (!data) return;
    setExporting(true);
    setExportError("");
    const res = await exportRaffleEntriesAction().catch(() => ({ error: FAILED }));
    setExporting(false);
    if ("error" in res) {
      setExportError(res.error);
      return;
    }
    const slug = data.promo.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "raffle";
    downloadCsv(res.csv, `${slug}-entries.csv`);
  };

  const dirty = !!data && !!draft && JSON.stringify(draft) !== JSON.stringify(data.promo);
  const phase = data ? rafflePhase(data.promo, true, now) : "off";
  const configured = !!data?.promo.id;

  return (
    <div className="admin rf-page rfl-page">
      <main className="admin__inner rfl-inner">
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

        {loadError && (
          <div className="rf-alert rf-alert--error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="rf-btn rf-btn--ghost" onClick={() => void load()}>Try again</button>
          </div>
        )}
        {!data && !loadError && <div className="rf-skeleton" aria-busy="true" aria-label="Loading raffle" />}

        {data && draft && (
          <>
            <RaffleHeader promo={data.promo} phase={phase} />

            {configured ? (
              <>
                <RaffleHero promo={data.promo} phase={phase} totals={data.totals} draws={data.draws} now={now} />
                <RaffleTodo
                  promo={data.promo}
                  phase={phase}
                  totals={data.totals}
                  entries={data.entries}
                  draws={data.draws}
                  onOpenOrders={onOpenOrders ?? (() => jumpTo("entries"))}
                  onJump={jumpTo}
                />
                <RaffleQuickActions onJump={jumpTo} onExport={() => void exportCsv()} exporting={exporting} hasEntries={data.entries.length > 0} />
                <DrawPanel promo={data.promo} draws={data.draws} ticketsInDraw={data.totals.counted} onDrawn={load} />
                <EntriesPanel entries={data.entries} exporting={exporting} exportError={exportError} onExport={() => void exportCsv()} />
              </>
            ) : (
              <p className="rfl-intro">
                Customers earn a ticket for every amount they spend and can buy extra slots. Tickets count once you
                confirm the order. Fill in the settings below and switch the raffle on to start.
              </p>
            )}

            <section id="rfl-settings" className="rfl-block" aria-labelledby="rfl-settings-h">
              <SectionLabel id="rfl-settings-h">Settings</SectionLabel>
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
            </section>

            {phase === "ended" && (
              <p className="rfl-muted rfl-new">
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
