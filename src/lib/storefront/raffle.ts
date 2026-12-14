// Prize raffle promo: "Spend ₱3,000, get a chance to win a HIFU".
//
// Two ways into the draw:
//   • EARNED: one ticket for every `ticketEvery` of product spend in an order
//     (₱3,000 → 1, ₱6,000 → 2). Measured on the re-priced product lines,
//     before any discount code, the same base the free-shipping bar uses.
//   • BOUGHT: extra "Raffle slot" lines at `slotPrice` each. A slot is a
//     virtual order line (no catalog product, `raffleSlot: true`), so every
//     total surface that sums order items already charges it. Slots never
//     count toward the earned-ticket spend.
//
// A ticket COUNTS only once the order is confirmed (owner decision 2026-12-11):
// a new order's tickets are "pending", a cancelled order's are gone.
//
// Like the Sale Campaign, the server never decides "is it live?" in a cached
// render: the window ships with the promo and is checked against the clock
// where it runs (browser for display, server at placement).
//
// Pure (no React, no DB). Shared by the storefront, the store admin, the
// server placement and the app. Covered by npm run test:raffle.

import { safeImageSrc } from "./hero-media";

/** `image` is the main photo (the round bubble); `images` are extra photos
 *  that join it in the raffle sheet's carousel. */
export type RafflePrize = { id: string; name: string; image?: string; images?: string[] };

/** Who may buy extra slots: nobody, only alongside products, or anyone
 *  (a slot-only order with no products and no shipping). */
export type RaffleSlotSales = "off" | "with_order" | "standalone";

/** What the store owner saves (branding.config.raffle). */
export type RafflePromo = {
  /** Stable per raffle. A new id means a new raffle: old orders' tickets stay
   *  with the raffle they were placed in. */
  id: string;
  enabled: boolean;
  title: string;
  startsAt: string;
  endsAt: string;
  prizes: RafflePrize[];
  /** Spend per earned ticket. 0 = spending earns nothing (slots only). */
  ticketEvery: number;
  slotPrice: number;
  slotSales: RaffleSlotSales;
  /** Free-text mechanics shown in the raffle sheet. */
  mechanics: string;
  /** DTI sales-promo permit number, shown on the promo when set. */
  permitNo: string;
  /** The small round prize bubble while browsing. */
  showBubble: boolean;
  /** Total entries (free + bought) this raffle holds. 0 = no limit. */
  totalSlots: number;
  /** Owner's raffle rules, one per line. Empty = the default rules
   *  (raffleRules), which spell out the refund-if-not-filled promise. */
  rules: string;
};

export type RafflePhase = "off" | "upcoming" | "live" | "ended";

/** What an order carries (StorefrontOrder.raffle), snapshotted at placement. */
export type OrderRaffle = {
  raffleId: string;
  title: string;
  earned: number;
  bought: number;
};

export const RAFFLE_TITLE_MAX = 60;
export const RAFFLE_PRIZE_NAME_MAX = 60;
export const RAFFLE_MECHANICS_MAX = 800;
export const RAFFLE_PERMIT_MAX = 60;
export const RAFFLE_MAX_PRIZES = 6;
export const RAFFLE_MAX_SLOTS_PER_ORDER = 20;
/** Extra photos per prize, on top of its main photo. */
export const RAFFLE_MAX_PRIZE_PHOTOS = 9;
export const RAFFLE_RULES_MAX = 1500;
export const RAFFLE_TOTAL_SLOTS_MAX = 100_000;
export const RAFFLE_SLOT_NAME = "Raffle slot";
export const DEFAULT_RAFFLE_TITLE = "Raffle Promo";
const MAX_AMOUNT = 1_000_000;

/** Order statuses whose tickets are in the draw. */
export const RAFFLE_COUNTED_STATUSES: readonly string[] = [
  "confirmed",
  "processing",
  "ready",
  "shipped",
  "delivered",
];

export const EMPTY_RAFFLE: RafflePromo = {
  id: "",
  enabled: false,
  title: DEFAULT_RAFFLE_TITLE,
  startsAt: "",
  endsAt: "",
  prizes: [],
  ticketEvery: 0,
  slotPrice: 0,
  slotSales: "off",
  mechanics: "",
  permitNo: "",
  showBubble: true,
  totalSlots: 0,
  rules: "",
};

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function amount(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_AMOUNT, Math.round(n * 100) / 100);
}

function instant(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
}

function cleanId(v: unknown): string {
  return typeof v === "string" ? v.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) : "";
}

function normalizePrize(raw: unknown, index: number): RafflePrize | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = text(o.name, RAFFLE_PRIZE_NAME_MAX);
  if (!name) return null;
  const extras = (Array.isArray(o.images) ? o.images : [])
    .map(safeImageSrc)
    .filter((src) => src !== "");
  // No main photo but extras: the first extra becomes the main one.
  const image = safeImageSrc(o.image) || extras.shift() || "";
  const images = [...new Set(extras)].filter((src) => src !== image).slice(0, RAFFLE_MAX_PRIZE_PHOTOS);
  return {
    id: cleanId(o.id) || `prize${index + 1}`,
    name,
    ...(image ? { image } : {}),
    ...(images.length > 0 ? { images } : {}),
  };
}

/** Coerce untrusted config/client input. Never throws. */
export function normalizeRafflePromo(input: unknown): RafflePromo {
  const o = (input ?? {}) as Record<string, unknown>;
  const startsAt = instant(o.startsAt);
  let endsAt = instant(o.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) endsAt = "";
  const slotSales: RaffleSlotSales =
    o.slotSales === "with_order" || o.slotSales === "standalone" ? o.slotSales : "off";
  const prizes = (Array.isArray(o.prizes) ? o.prizes : [])
    .map(normalizePrize)
    .filter((p): p is RafflePrize => p !== null)
    .slice(0, RAFFLE_MAX_PRIZES);
  const slotPrice = amount(o.slotPrice);
  return {
    id: cleanId(o.id),
    enabled: o.enabled === true,
    title: text(o.title, RAFFLE_TITLE_MAX) || DEFAULT_RAFFLE_TITLE,
    startsAt,
    endsAt,
    prizes,
    ticketEvery: amount(o.ticketEvery),
    slotPrice,
    // No price means nothing to sell.
    slotSales: slotPrice > 0 ? slotSales : "off",
    mechanics:
      typeof o.mechanics === "string" ? o.mechanics.trim().slice(0, RAFFLE_MECHANICS_MAX) : "",
    permitNo: text(o.permitNo, RAFFLE_PERMIT_MAX),
    showBubble: o.showBubble !== false,
    totalSlots: wholeCount(o.totalSlots),
    rules: typeof o.rules === "string" ? o.rules.trim().slice(0, RAFFLE_RULES_MAX) : "",
  };
}

function wholeCount(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(RAFFLE_TOTAL_SLOTS_MAX, n) : 0;
}

/** Slots still open, or null when the raffle has no limit. `taken` = entries
 *  (free + bought) already on non-cancelled orders of this raffle. */
export function raffleSlotsLeft(p: Pick<RafflePromo, "totalSlots">, taken: number): number | null {
  if (p.totalSlots <= 0) return null;
  return Math.max(0, p.totalSlots - Math.max(0, Math.floor(taken)));
}

/** Every entrant hears back after the draw, win or lose. */
export const RAFFLE_CONTACT_RULE =
  "Once the raffle is drawn, we will contact you through the email and contact number on your order to let you know if you won or not.";

/** The rules shoppers tick before buying slots: the owner's lines, or the
 *  defaults (limited slots, refund if not filled, more slots on demand). */
export function raffleRules(p: Pick<RafflePromo, "totalSlots" | "rules" | "endsAt">): string[] {
  const own = p.rules.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (own.length > 0) return own;
  const out: string[] = [];
  if (p.totalSlots > 0) {
    const n = p.totalSlots.toLocaleString("en-PH");
    out.push(`Only ${n} slots are available. Every entry, free or bought, uses one slot.`);
    out.push(
      `The draw happens only when all ${n} slots are filled. If they aren't filled by the end of the raffle, every bought slot is fully refunded.`,
    );
    out.push("Free slots you get from your purchase are not refunded if the raffle doesn't push through.");
    out.push("If more people want to join, the store may open more slots.");
  }
  out.push("Your entries count once the store confirms your order. A cancelled order loses its entries.");
  out.push("Winners are drawn at random from confirmed entries and announced by the store.");
  out.push(RAFFLE_CONTACT_RULE);
  return out;
}

/** Why an owner's "on" raffle can't be saved, or null when it can. */
export function raffleProblem(p: RafflePromo): string | null {
  if (!p.enabled) return null;
  if (!p.startsAt || !p.endsAt) return "Set when the raffle starts and ends (the end must be after the start).";
  if (p.prizes.length === 0) return "Add at least one prize.";
  if (p.ticketEvery <= 0 && p.slotSales === "off") {
    return "Set a spend per ticket, or let customers buy slots. Otherwise nobody can join.";
  }
  return null;
}

export function rafflePhase(
  p: RafflePromo | null | undefined,
  entitled: boolean,
  now: number = Date.now(),
): RafflePhase {
  if (!p || !entitled || !p.enabled || !p.id) return "off";
  const start = Date.parse(p.startsAt);
  const end = Date.parse(p.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "off";
  if (now < start) return "upcoming";
  return now < end ? "live" : "ended";
}

export function isRaffleLive(
  p: RafflePromo | null | undefined,
  entitled: boolean,
  now: number = Date.now(),
): boolean {
  return rafflePhase(p, entitled, now) === "live";
}

/** Earned tickets for a product spend. */
export function ticketsEarned(p: RafflePromo, productSubtotal: number): number {
  if (p.ticketEvery <= 0 || !(productSubtotal > 0)) return 0;
  // Cent-rounded so ₱2,999.999 float noise never loses a ticket at ₱3,000.
  return Math.floor(Math.round(productSubtotal * 100) / Math.round(p.ticketEvery * 100));
}

export type RaffleProgress = {
  earned: number;
  /** Spend still needed for the next ticket. */
  toNext: number;
  /** 0–1 toward the next ticket. */
  fraction: number;
};

/** The cart nudge, or null when spending earns nothing. */
export function raffleProgress(p: RafflePromo, productSubtotal: number): RaffleProgress | null {
  if (p.ticketEvery <= 0) return null;
  const sub = Math.max(0, productSubtotal);
  const earned = ticketsEarned(p, sub);
  const next = (earned + 1) * p.ticketEvery;
  const toNext = Math.max(0, Math.round((next - sub) * 100) / 100);
  const fraction = Math.max(0, Math.min(1, 1 - toNext / p.ticketEvery));
  return { earned, toNext, fraction };
}

/** "HIFU", "HIFU + 2 more prizes", or "" with no prizes. */
export function prizeHeadline(p: Pick<RafflePromo, "prizes">): string {
  const [first, ...rest] = p.prizes;
  if (!first) return "";
  if (rest.length === 0) return first.name;
  return `${first.name} + ${rest.length} more ${rest.length === 1 ? "prize" : "prizes"}`;
}

/** The bubble / banner line: "Chance to win HIFU". */
export function chanceToWinText(p: Pick<RafflePromo, "prizes">): string {
  const head = prizeHeadline(p);
  return head ? `Chance to win ${head}` : "Join the raffle";
}

const plural = (n: number) => (n === 1 ? "entry" : "entries");

/** The checkout line. `money` formats an amount in the store currency. */
export function raffleNudgeText(
  p: RafflePromo,
  progress: RaffleProgress | null,
  money: (n: number) => string,
): string {
  const head = p.prizes[0]?.name ?? "a prize";
  if (!progress) return `Buy a raffle slot for a chance to win ${head}`;
  if (progress.earned === 0) {
    return `Add ${money(progress.toNext)} more for a chance to win ${head}`;
  }
  return `You earned ${progress.earned} raffle ${plural(progress.earned)}. Add ${money(progress.toNext)} more for another`;
}

/** May this cart buy slots? `hasProducts` = the cart has product lines. */
export function slotsAllowed(p: RafflePromo, hasProducts: boolean): boolean {
  if (p.slotPrice <= 0) return false;
  if (p.slotSales === "standalone") return true;
  return p.slotSales === "with_order" && hasProducts;
}

export function clampSlots(n: unknown): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(RAFFLE_MAX_SLOTS_PER_ORDER, v);
}

export type RaffleSlotLine = {
  name: string;
  qty: number;
  price: number;
  raffleSlot: true;
};

export function raffleSlotLine(p: RafflePromo, qty: number): RaffleSlotLine {
  return { name: RAFFLE_SLOT_NAME, qty: clampSlots(qty), price: p.slotPrice, raffleSlot: true };
}

export function isRaffleSlotLine(item: unknown): boolean {
  return (item as { raffleSlot?: unknown } | null)?.raffleSlot === true;
}

/** Product lines and the number of slots asked for, as two new values. */
export function splitRaffleLines<T>(items: readonly T[]): { products: T[]; slots: number } {
  const products: T[] = [];
  let slots = 0;
  for (const it of items) {
    if (isRaffleSlotLine(it)) slots += clampSlots((it as { qty?: unknown }).qty);
    else products.push(it);
  }
  return { products, slots: Math.min(RAFFLE_MAX_SLOTS_PER_ORDER, slots) };
}

export function normalizeOrderRaffle(raw: unknown): OrderRaffle | null {
  const o = (raw ?? null) as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  const raffleId = cleanId(o.raffleId);
  if (!raffleId) return null;
  const earned = Math.max(0, Math.floor(Number(o.earned) || 0));
  const bought = Math.max(0, Math.floor(Number(o.bought) || 0));
  if (earned + bought === 0) return null;
  return { raffleId, title: text(o.title, RAFFLE_TITLE_MAX), earned, bought };
}

export function orderTicketCount(r: OrderRaffle | null | undefined): number {
  return r ? r.earned + r.bought : 0;
}

export function ticketsCount(status: string): boolean {
  return RAFFLE_COUNTED_STATUSES.includes(status);
}

export type RafflePlacement =
  | { error: string }
  | { slotLine: RaffleSlotLine | null; stamp: OrderRaffle | null };

/**
 * The server's raffle decision for one order: the slot line to append (priced
 * from config) and the tickets to stamp. Refuses slots the shopper can't buy
 * right now rather than dropping them, so nobody pays for a cart they weren't
 * shown. Pure: the caller passes the grant and the clock.
 */
export function raffleForOrder(
  p: RafflePromo,
  entitled: boolean,
  productSubtotal: number,
  slotsAsked: number,
  now: number = Date.now(),
  /** Entries already on non-cancelled orders (only matters with totalSlots). */
  taken: number = 0,
): RafflePlacement {
  const live = isRaffleLive(p, entitled, now);
  const slots = clampSlots(slotsAsked);
  const hasProducts = productSubtotal > 0;
  if (slots > 0 && !live) {
    return { error: "The raffle is closed, so raffle slots can't be bought right now. Please remove them from your cart." };
  }
  if (slots > 0 && !slotsAllowed(p, hasProducts)) {
    return {
      error:
        p.slotSales === "with_order"
          ? "Raffle slots can only be bought together with an order. Please add a product."
          : "Raffle slots aren't sold in this shop. Please remove them from your cart.",
    };
  }
  const left = raffleSlotsLeft(p, taken);
  if (slots > 0 && left !== null && slots > left) {
    return {
      error:
        left === 0
          ? "All raffle slots are taken. Please remove the raffle slots from your cart."
          : `Only ${left} raffle ${left === 1 ? "slot is" : "slots are"} left. Please lower your raffle slots to ${left}.`,
    };
  }
  if (!live) return { slotLine: null, stamp: null };
  // Free entries take whatever slots remain after the bought ones.
  const earnedFull = ticketsEarned(p, productSubtotal);
  const earned = left === null ? earnedFull : Math.min(earnedFull, left - slots);
  const stamp = earned + slots > 0 ? { raffleId: p.id, title: p.title, earned, bought: slots } : null;
  return { slotLine: slots > 0 ? raffleSlotLine(p, slots) : null, stamp };
}

export type RafflePhoto = { src: string; prizeName: string; prizeId: string };

/** Every prize photo in sheet order: each prize's main photo, then its extras. */
export function rafflePhotos(p: Pick<RafflePromo, "prizes">): RafflePhoto[] {
  return p.prizes.flatMap((prize) =>
    [prize.image, ...(prize.images ?? [])]
      .filter((src): src is string => typeof src === "string" && src !== "")
      .map((src) => ({ src, prizeName: prize.name, prizeId: prize.id })),
  );
}
