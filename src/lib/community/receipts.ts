// DM delivery + read receipts and the "online / last seen" line. Pure (no
// server imports); the app mirrors it in mobile/.../lib/receipts.ts.
//
//   sent      one grey tick   the server has it; the other person's app hasn't fetched since
//   delivered two grey ticks  their app reached the server after it was sent
//   read      two coloured    their read marker (CommunityRead) is at or past it
//
// Topic (channel) messages only ever show "sent": delivery to a whole channel
// isn't tracked per member.

import type { MessageReceipt, PeerReceipts } from "@/lib/mobile/contract";

export type Receipt = MessageReceipt;
export type { PeerReceipts };

/** How long after their app last reached us someone still counts as online. */
export const ONLINE_WINDOW_MS = 45_000;
/** Presence is written at most this often per participant (per server instance). */
export const PRESENCE_STAMP_GAP_MS = 5_000;

const time = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : Number.NaN);

/** The tick for one of MY messages, given when the peer's app fetched and read. */
export function receiptFor(createdAt: string, peer: PeerReceipts | null | undefined): Receipt {
  const at = time(createdAt);
  if (!peer || Number.isNaN(at)) return "sent";
  if (time(peer.readAt) >= at) return "read";
  if (time(peer.deliveredAt) >= at) return "delivered";
  return "sent";
}

/** Delivered can never trail read: reading it means it arrived. */
export function peerReceipts(lastSeenAt: Date | null, readAt: Date | null): PeerReceipts {
  const delivered = lastSeenAt && readAt ? (lastSeenAt > readAt ? lastSeenAt : readAt) : (lastSeenAt ?? readAt);
  return { deliveredAt: delivered?.toISOString() ?? null, readAt: readAt?.toISOString() ?? null };
}

export function isOnline(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  const t = time(lastSeenAt);
  return !Number.isNaN(t) && now - t < ONLINE_WINDOW_MS;
}

/** In-memory write throttle: true = stamp now (and remember it). */
export function claimPresenceStamp(seen: Map<string, number>, key: string, now: number, max = 20_000): boolean {
  const last = seen.get(key);
  if (last !== undefined && now - last < PRESENCE_STAMP_GAP_MS) return false;
  if (seen.size >= max) seen.clear();
  seen.set(key, now);
  return true;
}
