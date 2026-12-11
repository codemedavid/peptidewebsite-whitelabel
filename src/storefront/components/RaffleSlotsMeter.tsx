"use client";

// "Only 250 slots · 180 left" with a fill bar. Shared by the raffle sheet and
// the cart panel; the count comes from useRaffleAvailability.

import type { RaffleAvailability } from "@/actions/raffle";

export function RaffleSlotsMeter({ slots }: { slots: RaffleAvailability }) {
  const taken = Math.max(0, slots.total - slots.left);
  const fraction = slots.total > 0 ? Math.min(1, taken / slots.total) : 0;
  const total = slots.total.toLocaleString("en-PH");
  const status =
    slots.left === 0
      ? "All slots are taken"
      : `${slots.left.toLocaleString("en-PH")} ${slots.left === 1 ? "slot" : "slots"} left`;
  return (
    <div className={slots.left === 0 ? "sf-raffle-slots sf-raffle-slots--soldout" : "sf-raffle-slots"}>
      <p>
        <strong>Only {total} slots available</strong>
        <span>{status}</span>
      </p>
      <div
        className="sf-raffle-slots__bar"
        role="progressbar"
        aria-label="Raffle slots filled"
        aria-valuemin={0}
        aria-valuemax={slots.total}
        aria-valuenow={taken}
      >
        <span style={{ transform: `scaleX(${fraction})` }} />
      </div>
    </div>
  );
}
