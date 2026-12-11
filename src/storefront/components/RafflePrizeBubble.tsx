"use client";

// The Shopee-style prize bubble: a small round photo of the raffle prize
// floating in the corner with "Chance to win HIFU". Tap → the raffle sheet
// (prizes, how to join, end date, my entries, "Buy a slot"). Shows only while
// the raffle is live on THIS browser's clock; dismissible for the session.

import { useEffect, useRef, useState } from "react";

import { getMyRaffleTicketsAction, type MyRaffleTickets } from "@/actions/raffle";
import { imageUrl } from "@/lib/media/image-url";
import { chanceToWinText, isRaffleLive, rafflePhotos, raffleRules, type RafflePromo } from "@/lib/storefront/raffle";
import { RafflePhotoCarousel } from "./RafflePhotoCarousel";
import { RaffleSlotsMeter } from "./RaffleSlotsMeter";
import { useRaffleAvailability } from "./use-raffle-availability";
import "./raffle.css";

const HIDE_KEY = "sf_raffle_bubble_hidden";
const CLOCK_TICK_MS = 60_000;

type Props = {
  raffle: RafflePromo | undefined;
  currency: string;
  /** Customer accounts on: the sheet can show the shopper's own entries. */
  accountsEnabled: boolean;
  /** The cart has products (a "with order" raffle sells slots only then). */
  hasProducts: boolean;
  hidden?: boolean;
  onBuySlot: () => void;
};

function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const DAY_MS = 86_400_000;

function dateLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "52 days left", "Last day to join", or "" once it's over. */
function timeLeftLabel(endsAt: string, now: number): string {
  const end = Date.parse(endsAt);
  if (!Number.isFinite(end) || end <= now) return "";
  const days = Math.ceil((end - now) / DAY_MS);
  return days <= 1 ? "Last day to join" : `${days} days left`;
}

export function RafflePrizeBubble({ raffle, currency, accountsEnabled, hasProducts, hidden, onBuySlot }: Props) {
  const now = useClock();
  const [dismissed, setDismissed] = useState(true);
  const [open, setOpen] = useState(false);

  // Read after mount: sessionStorage doesn't exist during the server render.
  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(HIDE_KEY) === raffle?.id);
    } catch {
      setDismissed(false);
    }
  }, [raffle?.id]);

  if (!raffle || hidden || !isRaffleLive(raffle, true, now)) return null;
  const prize = raffle.prizes[0];
  const label = chanceToWinText(raffle);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(HIDE_KEY, raffle.id);
    } catch {
      // Private mode: it just comes back next visit.
    }
  };

  return (
    <>
      {raffle.showBubble && !dismissed && (
        <div className="sf-raffle-bubble">
          <button type="button" className="sf-raffle-bubble__btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
            <span className="sf-raffle-bubble__img">
              {prize?.image ? <img src={imageUrl(prize.image, { width: 128 })} alt="" width={64} height={64} /> : <span aria-hidden="true">🎁</span>}
            </span>
            <span className="sf-raffle-bubble__label">{label}</span>
          </button>
          <button type="button" className="sf-raffle-bubble__close" onClick={dismiss} aria-label="Hide the raffle bubble">
            ×
          </button>
        </div>
      )}
      {open && (
        <RaffleSheet
          raffle={raffle}
          currency={currency}
          accountsEnabled={accountsEnabled}
          canBuySlot={raffle.slotSales === "standalone" || (raffle.slotSales === "with_order" && hasProducts)}
          onClose={() => setOpen(false)}
          onBuySlot={() => {
            setOpen(false);
            onBuySlot();
          }}
        />
      )}
    </>
  );
}

type SheetProps = {
  raffle: RafflePromo;
  currency: string;
  accountsEnabled: boolean;
  canBuySlot: boolean;
  onClose: () => void;
  onBuySlot: () => void;
};

function RaffleSheet({ raffle, currency, accountsEnabled, canBuySlot, onClose, onBuySlot }: SheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [mine, setMine] = useState<MyRaffleTickets | null>(null);
  /** Index of the photo shown full screen, or null. */
  const [zoom, setZoom] = useState<number | null>(null);
  /** When the sheet opened: enough precision for a "days left" line. */
  const [openedAt] = useState(() => Date.now());
  const photos = rafflePhotos(raffle);
  const slots = useRaffleAvailability(raffle.totalSlots > 0, raffle.id);
  const soldOut = slots !== null && slots.left === 0;

  // The "Get the app" bar lives outside the storefront tree and would cover
  // the sheet's button; hide it while the sheet is open (raffle.css).
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sfOverlay = "raffle";
    return () => {
      delete root.dataset.sfOverlay;
    };
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc steps back one layer: the enlarged photo first, then the sheet.
      if (zoom !== null) setZoom(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, zoom]);

  useEffect(() => {
    if (!accountsEnabled) return;
    let alive = true;
    getMyRaffleTicketsAction()
      .then((r) => {
        if (alive && "ok" in r) setMine(r.tickets);
      })
      // Signed out or offline: the sheet just doesn't show a count.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [accountsEnabled]);

  const money = (n: number) => `${currency}${n.toLocaleString()}`;
  const slotNote = raffle.slotSales === "with_order" ? " Add slots in your cart with any order." : "";
  const mineTotal = mine ? mine.counted + mine.pending : 0;
  const timeLeft = timeLeftLabel(raffle.endsAt, openedAt);

  return (
    <div className="sf-raffle-sheet" role="presentation" onClick={onClose}>
      <section
        className="sf-raffle-sheet__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-raffle-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="sf-raffle-sheet__close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <p className="sf-raffle-sheet__eyebrow">Raffle promo</p>
        <h2 id="sf-raffle-sheet-title" className="sf-raffle-sheet__title">{raffle.title}</h2>
        <dl className="sf-raffle-sheet__dates">
          <div>
            <dt>Starts</dt>
            <dd>{dateLabel(raffle.startsAt)}</dd>
          </div>
          <div>
            <dt>Ends</dt>
            <dd>{dateLabel(raffle.endsAt)}</dd>
          </div>
        </dl>
        {timeLeft && <p className="sf-raffle-sheet__left">⏳ {timeLeft}</p>}

        {photos.length > 0 ? (
          <RafflePhotoCarousel photos={photos} variant="sheet" onOpen={setZoom} />
        ) : (
          <p className="sf-raffle-sheet__prize-names">🎁 {raffle.prizes.map((p) => p.name).join(" · ")}</p>
        )}
        {photos.length > 0 && raffle.prizes.length > 1 && (
          <p className="sf-raffle-sheet__prize-names">Prizes: {raffle.prizes.map((p) => p.name).join(" · ")}</p>
        )}

        {slots && <RaffleSlotsMeter slots={slots} />}

        <h3 className="sf-raffle-sheet__h">How to join</h3>
        <ol className="sf-raffle-sheet__steps">
          {raffle.ticketEvery > 0 && <li>Get 1 entry for every {money(raffle.ticketEvery)} you spend in one order.</li>}
          {raffle.slotSales !== "off" && <li>Buy extra raffle slots for {money(raffle.slotPrice)} each.{slotNote}</li>}
        </ol>
        {raffle.mechanics && <p className="sf-raffle-sheet__mechanics">{raffle.mechanics}</p>}

        <h3 className="sf-raffle-sheet__h">Raffle rules</h3>
        <ul className="sf-raffle-sheet__rules">
          {raffleRules(raffle).map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>

        {mine && mineTotal > 0 && (
          <p className="sf-raffle-sheet__mine" role="status">
            You have <strong>{mine.counted}</strong> {mine.counted === 1 ? "entry" : "entries"} in the draw
            {mine.pending > 0 ? `, plus ${mine.pending} waiting for confirmation` : ""}.
          </p>
        )}

        <div className="sf-raffle-sheet__actions">
          {soldOut ? (
            <button type="button" className="btn sf-raffle-soldout-btn" disabled>
              All slots taken
            </button>
          ) : canBuySlot ? (
            <button type="button" className="btn btn-primary" onClick={onBuySlot}>
              Buy a slot · {money(raffle.slotPrice)}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Start shopping
            </button>
          )}
        </div>
        {raffle.permitNo && <p className="sf-raffle-sheet__permit">Per DTI Fair Trade Permit No. {raffle.permitNo}</p>}
      </section>
      {zoom !== null && (
        <div
          className="sf-raffle-zoom"
          role="dialog"
          aria-modal="true"
          aria-label="Prize photos"
          onClick={(e) => {
            // Only a tap on the dark backdrop closes; swipes and arrows don't.
            e.stopPropagation();
            if (e.target === e.currentTarget) setZoom(null);
          }}
        >
          <RafflePhotoCarousel photos={photos} variant="zoom" startIndex={zoom} />
          <button type="button" className="sf-raffle-zoom__close" onClick={() => setZoom(null)} aria-label="Close the photos">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
