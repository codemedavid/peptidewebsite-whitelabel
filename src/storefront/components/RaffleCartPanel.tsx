"use client";

// Cart step: the raffle nudge ("Add ₱650 more for a chance to win HIFU"), the
// progress toward the next ticket, and the "Buy another slot" stepper. Display
// only: placement re-derives tickets and re-prices slots (orders.ts stampRaffle).

import { imageUrl } from "@/lib/media/image-url";
import {
  RAFFLE_MAX_SLOTS_PER_ORDER,
  raffleNudgeText,
  raffleProgress,
  raffleRules,
  type RafflePromo,
} from "@/lib/storefront/raffle";
import { RaffleSlotsMeter } from "./RaffleSlotsMeter";
import { useRaffleAvailability } from "./use-raffle-availability";
import "./raffle.css";

type Props = {
  raffle: RafflePromo;
  currency: string;
  /** Product subtotal (slots excluded), the base tickets are earned on. */
  productSubtotal: number;
  slots: number;
  canBuySlots: boolean;
  onSlots: (n: number) => void;
  /** The shopper ticked the raffle rules (needed before checkout with slots). */
  rulesAccepted: boolean;
  onRulesAccepted: (ok: boolean) => void;
};

export function RaffleCartPanel({
  raffle,
  currency,
  productSubtotal,
  slots,
  canBuySlots,
  onSlots,
  rulesAccepted,
  onRulesAccepted,
}: Props) {
  const availability = useRaffleAvailability(raffle.totalSlots > 0, raffle.id);
  const maxSlots = Math.min(RAFFLE_MAX_SLOTS_PER_ORDER, availability?.left ?? RAFFLE_MAX_SLOTS_PER_ORDER);
  const soldOut = availability !== null && availability.left === 0;
  const money = (n: number) => `${currency}${n.toLocaleString()}`;
  const progress = productSubtotal > 0 ? raffleProgress(raffle, productSubtotal) : null;
  const prize = raffle.prizes[0];
  const nudge = raffleNudgeText(raffle, productSubtotal > 0 || !canBuySlots ? progress : null, money);
  const totalEntries = (progress?.earned ?? 0) + slots;
  const entryWord = totalEntries === 1 ? "entry" : "entries";

  return (
    <section className="sf-raffle-cart" aria-label={raffle.title}>
      <div className="sf-raffle-cart__head">
        <span className="sf-raffle-cart__prize" aria-hidden="true">
          {prize?.image ? <img src={imageUrl(prize.image, { width: 96 })} alt="" width={44} height={44} /> : <span>🎁</span>}
        </span>
        <div className="sf-raffle-cart__copy">
          <strong>{nudge}</strong>
          {totalEntries > 0 && (
            <span>
              {totalEntries} {entryWord} in {raffle.title}. They count once your order is confirmed.
            </span>
          )}
        </div>
      </div>
      {progress && (
        <div
          className="sf-raffle-cart__bar"
          role="progressbar"
          aria-label="Progress to your next raffle entry"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress.fraction * 100)}
        >
          <span style={{ transform: `scaleX(${progress.fraction})` }} />
        </div>
      )}
      {availability && <RaffleSlotsMeter slots={availability} />}
      {canBuySlots && !(soldOut && slots === 0) && (
        <div className="sf-raffle-cart__slots">
          <span>
            {slots > 0 ? "Extra raffle slots" : "Want another chance?"}
            <small>{money(raffle.slotPrice)} per slot</small>
          </span>
          {slots === 0 ? (
            <button type="button" className="sf-raffle-cart__add" onClick={() => onSlots(1)}>
              + Buy a slot
            </button>
          ) : (
            <div className="sf-raffle-cart__stepper" role="group" aria-label="Raffle slots">
              <button type="button" aria-label="One less slot" onClick={() => onSlots(slots - 1)}>−</button>
              <output aria-live="polite">{slots}</output>
              <button
                type="button"
                aria-label="One more slot"
                disabled={slots >= maxSlots}
                onClick={() => onSlots(slots + 1)}
              >
                +
              </button>
            </div>
          )}
        </div>
      )}
      {slots > maxSlots && (
        <p className="sf-raffle-cart__warn" role="alert">
          {maxSlots === 0 ? "All raffle slots are taken." : `Only ${maxSlots} raffle ${maxSlots === 1 ? "slot is" : "slots are"} left.`}{" "}
          <button type="button" onClick={() => onSlots(maxSlots)}>
            {maxSlots === 0 ? "Remove slots" : `Change to ${maxSlots}`}
          </button>
        </p>
      )}
      {slots > 0 && (
        <div className="sf-raffle-cart__rules">
          <details>
            <summary>Read the raffle rules</summary>
            <ul>
              {raffleRules(raffle).map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </details>
          <label>
            <input type="checkbox" checked={rulesAccepted} onChange={(e) => onRulesAccepted(e.target.checked)} />
            <span>I have read and agree to the raffle rules.</span>
          </label>
        </div>
      )}
    </section>
  );
}
