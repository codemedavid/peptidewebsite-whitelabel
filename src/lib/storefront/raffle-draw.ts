// Raffle entries and the draw: pure rules behind the store admin's Entries
// list, the CSV export and the "Draw a winner" button. Covered by
// npm run test:raffle.
//
// Every counted ticket gets a number, in order-placement order (ties broken by
// order number), so "ticket #37 of 120" can be checked against the export.
// The draw picks a ticket number uniformly, so a buyer with 3 tickets is 3×
// as likely as one with 1. Orders that already won are skipped when the owner
// draws the next prize.

import { normalizeOrderRaffle, orderTicketCount, ticketsCount } from "./raffle";

export type RaffleOrderRow = {
  id: string;
  orderNumber: string;
  status: string;
  createdAt: string;
  customerName: string;
  phone: string;
  email: string;
  raffle: unknown;
};

export type RaffleEntry = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  email: string;
  status: string;
  createdAt: string;
  earned: number;
  bought: number;
  tickets: number;
  /** In the draw (order confirmed or later). */
  counted: boolean;
  /** First / last ticket number; 0 when not counted. */
  firstTicket: number;
  lastTicket: number;
};

export type RaffleDraw = {
  id: string;
  at: string;
  raffleId: string;
  prizeId: string;
  prizeName: string;
  orderId: string;
  orderNumber: string;
  winnerName: string;
  ticketNo: number;
  totalTickets: number;
};

export type RaffleTotals = { counted: number; pending: number; buyers: number };

/** Entries for one raffle, numbered. Orders of other raffles are ignored. */
export function buildRaffleEntries(rows: readonly RaffleOrderRow[], raffleId: string): RaffleEntry[] {
  const mine = rows
    .map((r) => ({ r, stamp: normalizeOrderRaffle(r.raffle) }))
    .filter((x) => x.stamp && x.stamp.raffleId === raffleId && x.r.status !== "cancelled")
    .sort(
      (a, b) =>
        Date.parse(a.r.createdAt) - Date.parse(b.r.createdAt) ||
        a.r.orderNumber.localeCompare(b.r.orderNumber),
    );
  let next = 1;
  return mine.map(({ r, stamp }) => {
    const tickets = orderTicketCount(stamp);
    const counted = ticketsCount(r.status);
    const firstTicket = counted ? next : 0;
    if (counted) next += tickets;
    return {
      orderId: r.id,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      phone: r.phone,
      email: r.email,
      status: r.status,
      createdAt: r.createdAt,
      earned: stamp?.earned ?? 0,
      bought: stamp?.bought ?? 0,
      tickets,
      counted,
      firstTicket,
      lastTicket: counted ? next - 1 : 0,
    };
  });
}

export function raffleTotals(entries: readonly RaffleEntry[]): RaffleTotals {
  const buyers = new Set<string>();
  let counted = 0;
  let pending = 0;
  for (const e of entries) {
    if (e.counted) {
      counted += e.tickets;
      buyers.add(e.phone || e.email || e.orderId);
    } else {
      pending += e.tickets;
    }
  }
  return { counted, pending, buyers: buyers.size };
}

export type DrawPick = { entry: RaffleEntry; ticketNo: number; totalTickets: number };

/**
 * Pick a winning ticket. `random` returns an integer in [0, n) (the server
 * passes crypto.randomInt). Orders in `excludeOrderIds` (earlier winners)
 * are left out of the pool.
 */
export function pickWinner(
  entries: readonly RaffleEntry[],
  random: (n: number) => number,
  excludeOrderIds: readonly string[] = [],
): DrawPick | null {
  const pool = entries.filter((e) => e.counted && e.tickets > 0 && !excludeOrderIds.includes(e.orderId));
  const total = pool.reduce((s, e) => s + e.tickets, 0);
  if (total === 0) return null;
  const r = random(total);
  if (!Number.isInteger(r) || r < 0 || r >= total) return null;
  let acc = 0;
  for (const entry of pool) {
    acc += entry.tickets;
    if (r < acc) {
      // Report the ticket's number in the FULL list, so it matches the export.
      const offset = r - (acc - entry.tickets);
      return { entry, ticketNo: entry.firstTicket + offset, totalTickets: total };
    }
  }
  return null;
}

export const RAFFLE_MAX_DRAWS = 50;

export function normalizeRaffleDraws(raw: unknown): RaffleDraw[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .map((d) => ({
      id: String(d.id ?? ""),
      at: String(d.at ?? ""),
      raffleId: String(d.raffleId ?? ""),
      prizeId: String(d.prizeId ?? ""),
      prizeName: String(d.prizeName ?? "").slice(0, 60),
      orderId: String(d.orderId ?? ""),
      orderNumber: String(d.orderNumber ?? ""),
      winnerName: String(d.winnerName ?? "").slice(0, 120),
      ticketNo: Math.max(0, Math.floor(Number(d.ticketNo) || 0)),
      totalTickets: Math.max(0, Math.floor(Number(d.totalTickets) || 0)),
    }))
    .filter((d) => d.id && d.raffleId && d.orderId)
    .slice(-RAFFLE_MAX_DRAWS);
}

function csvCell(v: string | number): string {
  const s = String(v);
  // Neutralise spreadsheet formulas, then quote.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function ticketRange(e: RaffleEntry): string {
  if (!e.counted) return "";
  return e.firstTicket === e.lastTicket ? `#${e.firstTicket}` : `#${e.firstTicket}-#${e.lastTicket}`;
}

export function raffleEntriesCsv(entries: readonly RaffleEntry[]): string {
  const head = ["Order", "Customer", "Phone", "Email", "Status", "Placed", "Earned", "Bought", "Tickets", "Ticket numbers"];
  const lines = entries.map((e) =>
    [
      e.orderNumber,
      e.customerName,
      e.phone,
      e.email,
      e.counted ? e.status : `${e.status} (pending)`,
      e.createdAt,
      e.earned,
      e.bought,
      e.tickets,
      ticketRange(e),
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.map(csvCell).join(","), ...lines].join("\n");
}

/** Entries (free + bought) already used in one raffle: every non-cancelled
 *  order, confirmed or not, holds its slots so the cap can't be oversold. */
export function raffleEntriesTaken(
  rows: ReadonlyArray<{ status: string; raffle: unknown }>,
  raffleId: string,
): number {
  let taken = 0;
  for (const r of rows) {
    if (r.status === "cancelled") continue;
    const stamp = normalizeOrderRaffle(r.raffle);
    if (stamp && stamp.raffleId === raffleId) taken += orderTicketCount(stamp);
  }
  return taken;
}
