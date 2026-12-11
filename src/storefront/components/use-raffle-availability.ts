"use client";

// "N of 250 slots left": a live count read when a raffle surface opens (the
// sheet, the cart). Only a capped raffle (totalSlots > 0) asks the server.

import { useEffect, useState } from "react";

import { getRaffleAvailabilityAction, type RaffleAvailability } from "@/actions/raffle";

export function useRaffleAvailability(active: boolean, raffleId: string): RaffleAvailability | null {
  const [slots, setSlots] = useState<RaffleAvailability | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    getRaffleAvailabilityAction()
      .then((r) => {
        if (alive && "ok" in r) setSlots(r.slots);
      })
      // Offline: the count just doesn't show; placement still enforces it.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [active, raffleId]);
  return active ? slots : null;
}
