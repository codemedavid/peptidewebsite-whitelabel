// Message ticks and "online / last seen", mirroring the server's
// src/lib/community/receipts.ts. Pure: scripts/test-community-lib.ts runs it.
//
//   pending    clock          still sending from this phone
//   sent       one tick       the store has it; their app hasn't fetched since
//   delivered  two ticks      their app has it (muted, like WhatsApp's grey)
//   read       two coloured   they opened the chat past it
import type { MessageReceipt, PeerReceipts } from "@contract";
import { parseHex } from "./color";

export type TickState = MessageReceipt | "pending";

const ONLINE_WINDOW_MS = 45_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const LOCALE = "en-PH";

const time = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : Number.NaN);

/** The tick for one of MY messages. No receipts (a topic, an older server) → one tick. */
export function receiptFor(createdAt: string, peer: PeerReceipts | null | undefined): MessageReceipt {
  const at = time(createdAt);
  if (!peer || Number.isNaN(at)) return "sent";
  if (time(peer.readAt) >= at) return "read";
  if (time(peer.deliveredAt) >= at) return "delivered";
  return "sent";
}

export function isOnline(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  const t = time(lastSeenAt);
  return !Number.isNaN(t) && now - t < ONLINE_WINDOW_MS;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "online", "last seen just now", "last seen 12 min ago", "last seen today at 3:04 PM", … null = never. */
export function lastSeenLabel(lastSeenAt: string | null | undefined, now = Date.now()): string | null {
  const t = time(lastSeenAt);
  if (Number.isNaN(t)) return null;
  const diff = now - t;
  if (diff < ONLINE_WINDOW_MS) return "online";
  if (diff < 2 * MINUTE) return "last seen just now";
  if (diff < HOUR) return `last seen ${Math.floor(diff / MINUTE)} min ago`;
  const d = new Date(t);
  const today = new Date(now);
  const clock = d.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, today)) return `last seen today at ${clock}`;
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(d, yesterday)) return `last seen yesterday at ${clock}`;
  return `last seen ${d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" })}`;
}

/** Screen-reader words for a tick. */
export function tickLabel(state: TickState): string {
  if (state === "pending") return "Sending";
  if (state === "sent") return "Sent";
  if (state === "delivered") return "Delivered";
  return "Seen";
}

function luminance(hex: string): number | null {
  const c = parseHex(hex);
  if (!c) return null;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return 1;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** WhatsApp's seen-blue first, then a deep blue for light bubbles. */
const SEEN_CANDIDATES = ["#53BDEB", "#0B57D0"];
const MIN_TICK_CONTRAST = 2.2;

/**
 * The "seen" colour on MY bubble (the store's brand colour): whichever blue
 * stands out on it, or, on a bubble where neither blue reads (a mid blue
 * brand), the bubble's own text colour at full strength. Delivered ticks are
 * drawn muted, so seen still stands apart.
 */
export function seenTickColor(bubble: string, onBubble: string): string {
  const best = SEEN_CANDIDATES.map((c) => ({ c, r: contrastRatio(c, bubble) })).sort((a, b) => b.r - a.r)[0];
  return best && best.r >= MIN_TICK_CONTRAST ? best.c : onBubble;
}
