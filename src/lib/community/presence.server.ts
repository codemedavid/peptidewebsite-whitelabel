import "server-only";

import { withTenant, type TenantTx } from "@/lib/db/tenant-client";
import { claimPresenceStamp, peerReceipts, type PeerReceipts } from "./receipts";

/**
 * Presence (when a participant's app last reached the community API) and the
 * DM receipts built from it. See receipts.ts for the tick rules. Not the
 * storefront's "Live now" visitor count (lib/presence/live.ts).
 *
 * touchPresence runs from withCommunity via after(), so it never slows a
 * response, and is throttled in memory so an open chat polling every 3 s
 * writes at most once per PRESENCE_STAMP_GAP_MS. Never throws.
 */

const lastStamp = new Map<string, number>();

/** Tests only: forget the throttle so the next request stamps at once. */
export function forgetPresenceStamps(): void {
  lastStamp.clear();
}

export async function touchPresence(tenantId: string, participantKey: string): Promise<void> {
  const key = `${tenantId}:${participantKey}`;
  const now = new Date();
  if (!claimPresenceStamp(lastStamp, key, now.getTime())) return;
  try {
    await withTenant(tenantId, (db) =>
      db.communityPresence.upsert({
        where: { tenantId_participantKey: { tenantId, participantKey } },
        create: { tenantId, participantKey, lastSeenAt: now },
        update: { lastSeenAt: now },
      }),
    );
  } catch (e) {
    // Lose the stamp, not the request: the next request tries again.
    lastStamp.delete(key);
    console.error(`[community-presence] stamp failed: ${e instanceof Error ? e.name : "Error"}`);
  }
}

export type PeerStatus = { receipts: PeerReceipts; lastSeenAt: string | null };

/** One DM's other side: when their app last fetched, and how far they've read. */
export async function loadPeerStatus(db: TenantTx, conversationId: string, peerKey: string): Promise<PeerStatus> {
  const [presence, read] = await Promise.all([
    db.communityPresence.findFirst({ where: { participantKey: peerKey }, select: { lastSeenAt: true } }),
    db.communityRead.findFirst({ where: { participantKey: peerKey, threadType: "dm", threadId: conversationId }, select: { lastReadAt: true } }),
  ]);
  const lastSeenAt = presence?.lastSeenAt ?? null;
  return { receipts: peerReceipts(lastSeenAt, read?.lastReadAt ?? null), lastSeenAt: lastSeenAt?.toISOString() ?? null };
}

/** The inbox's DMs at once: conversation id → the peer's status. Two queries. */
export async function loadInboxReceipts(
  db: TenantTx,
  dms: Array<{ conversationId: string; peerKey: string }>,
): Promise<Map<string, PeerStatus>> {
  const out = new Map<string, PeerStatus>();
  if (dms.length === 0) return out;
  const peerKeys = [...new Set(dms.map((d) => d.peerKey))];
  const [presence, reads] = await Promise.all([
    db.communityPresence.findMany({ where: { participantKey: { in: peerKeys } }, select: { participantKey: true, lastSeenAt: true } }),
    db.communityRead.findMany({
      where: { threadType: "dm", threadId: { in: dms.map((d) => d.conversationId) }, participantKey: { in: peerKeys } },
      select: { participantKey: true, threadId: true, lastReadAt: true },
    }),
  ]);
  const seen = new Map(presence.map((p) => [p.participantKey, p.lastSeenAt]));
  const readAt = new Map(reads.map((r) => [`${r.threadId}|${r.participantKey}`, r.lastReadAt]));
  for (const { conversationId, peerKey } of dms) {
    const lastSeenAt = seen.get(peerKey) ?? null;
    out.set(conversationId, {
      receipts: peerReceipts(lastSeenAt, readAt.get(`${conversationId}|${peerKey}`) ?? null),
      lastSeenAt: lastSeenAt?.toISOString() ?? null,
    });
  }
  return out;
}
