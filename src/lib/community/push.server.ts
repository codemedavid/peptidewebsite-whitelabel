import "server-only";

import { prisma } from "@/lib/db/prisma";
import { hasFeature } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { isModuleAllowed } from "@/storefront/admin/staff-permissions";
import { customerStampFor, resolveActor, storeAvailability } from "@/lib/mobile/auth";
import { deliverPush, type OutgoingPush, type Recipient } from "@/lib/mobile/push";
import { decodeSubject } from "@/lib/mobile/sessions";
import { STORE_KEY, authorKeyFor, customerKey, parseParticipantKey } from "./keys";
import { isAudience } from "./rules";
import { firstName } from "./text";
import { buildTopicPush, teamPushAudience, topicPushAudience } from "./topic-push";

/**
 * Community pushes, through the same Expo sender as new-order alerts.
 *
 *   DM   → the OTHER participant's phones: a customer's own sessions, or — for
 *          the store — the owner's and every staff phone holding `community`.
 *   drop / group buy broadcast → every approved member's phones.
 *   topic message → every approved member who can see the channel AND every
 *          store-team phone holding `community`, except the sender and anyone
 *          who muted the channel (CommunityChannelMute — team members mute
 *          personally as `team:<authorKey>`).
 *
 * Payload is {type, threadId} only; the lock screen names the sender but never
 * shows the message. Every recipient is re-authorised at send time (live
 * session, current credential stamp, still approved / still a moderator), and
 * `MobilePushDevice.messages` is the per-phone opt-out. Never throws.
 */


/**
 * At most one DM push per conversation per recipient every 3 minutes, so a
 * burst of messages buzzes a phone once. In-memory (per server instance): on
 * several instances a recipient can get one push per instance per window,
 * which is acceptable for a courtesy throttle.
 */
const DM_PUSH_GAP_MS = 3 * 60 * 1000;
const MAX_THROTTLE_ENTRIES = 10_000;
const lastDmPush = new Map<string, number>();

/** true = send now (and remember it); false = a push went out recently. */
export function claimDmPushSlot(key: string, now = Date.now()): boolean {
  const last = lastDmPush.get(key);
  if (last !== undefined && now - last < DM_PUSH_GAP_MS) return false;
  if (lastDmPush.size >= MAX_THROTTLE_ENTRIES) {
    for (const [k, t] of lastDmPush) if (now - t >= DM_PUSH_GAP_MS) lastDmPush.delete(k);
    if (lastDmPush.size >= MAX_THROTTLE_ENTRIES) lastDmPush.clear();
  }
  lastDmPush.set(key, now);
  return true;
}

type Device = { id: string; expoPushToken: string; platform: string; session: { subject: string; credentialStamp: string } };

async function liveDevices(tenantId: string, subjects?: string[]): Promise<Device[]> {
  return prisma.mobilePushDevice.findMany({
    where: {
      tenantId,
      messages: true,
      session: {
        revokedAt: null,
        refreshExpiresAt: { gt: new Date() },
        ...(subjects ? { subject: { in: subjects } } : {}),
      },
    },
    select: { id: true, expoPushToken: true, platform: true, session: { select: { subject: true, credentialStamp: true } } },
  });
}

const toRecipient = (d: Device): Recipient => ({ id: d.id, token: d.expoPushToken, platform: d.platform });

/**
 * Phones of these customers whose sessions still match an active account —
 * and, unless `anyMember` (an update about the customer's OWN order), an
 * approved community member.
 */
async function customerRecipients(tenantId: string, customerIds: string[], anyMember = false): Promise<Recipient[]> {
  if (customerIds.length === 0) return [];
  const devices = await liveDevices(tenantId, customerIds.map((id) => `customer:${id}`));
  if (devices.length === 0) return [];
  const accounts = await prisma.storefrontCustomer.findMany({
    where: {
      tenantId,
      id: { in: customerIds },
      status: "active",
      ...(anyMember ? {} : { communityMember: { status: "approved" } }),
    },
    select: { id: true, email: true, passwordHash: true, sessionVersion: true },
  });
  const stamps = new Map(accounts.map((a) => [a.id, customerStampFor(a.email, a.passwordHash, a.sessionVersion)]));
  return devices
    .filter((d) => {
      const s = decodeSubject(d.session.subject);
      return s?.kind === "customer" && stamps.get(s.id) === d.session.credentialStamp;
    })
    .map(toRecipient);
}

type TeamRecipient = Recipient & { authorKey: string };

/** The store's phones: owner + staff with the module, each tagged with who holds it (`owner | s:<id>`). */
async function teamRecipients(tenantId: string, moduleKey = "community"): Promise<TeamRecipient[]> {
  const out: TeamRecipient[] = [];
  for (const d of await liveDevices(tenantId)) {
    const s = decodeSubject(d.session.subject);
    if (!s || s.kind === "customer") continue;
    const actor = await resolveActor(tenantId, s);
    if (actor && actor.stamp === d.session.credentialStamp && isModuleAllowed(actor.actor, moduleKey)) {
      out.push({ ...toRecipient(d), authorKey: authorKeyFor(s) });
    }
  }
  return out;
}

async function storeRecipients(tenantId: string, moduleKey = "community"): Promise<Recipient[]> {
  return (await teamRecipients(tenantId, moduleKey)).map(({ id, token, platform }) => ({ id, token, platform }));
}

async function send(tenantId: string, recipients: Recipient[], message: OutgoingPush): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, status: true } });
  if (await storeAvailability(tenant)) return;
  if (!(await hasFeature(tenantId, FEATURES.MOBILE_COMMUNITY))) return;
  if (recipients.length > 0) await deliverPush(recipients, message, "messages");
}

function logFailure(kind: string, e: unknown) {
  const code = e && typeof e === "object" && "code" in e ? ` (${String((e as { code: unknown }).code)})` : "";
  console.error(`[community-push] ${kind} failed: ${e instanceof Error ? e.name : "Error"}${code}`);
}

export async function notifyDm(args: {
  tenantId: string;
  conversationId: string;
  senderKey: string;
  recipientKey: string;
  senderName: string;
  storeName: string;
}): Promise<void> {
  try {
    const ref = parseParticipantKey(args.recipientKey);
    if (!ref) return;
    if (!claimDmPushSlot(`${args.tenantId}:${args.conversationId}:${args.recipientKey}`)) return;
    const recipients = ref.kind === "store" ? await storeRecipients(args.tenantId) : await customerRecipients(args.tenantId, [ref.id]);
    const from = args.senderKey === STORE_KEY ? args.storeName : firstName(args.senderName);
    await send(args.tenantId, recipients, {
      title: args.storeName,
      body: `New message from ${from}`,
      data: { type: "dm", threadId: args.conversationId },
    });
  } catch (e) {
    logFailure("dm", e);
  }
}

/**
 * A chat message in a channel topic. Throttled per recipient per topic (the DM
 * gap), so a busy thread buzzes each phone once while the replies keep coming —
 * but someone who hasn't been pushed yet (the person being answered) still is.
 */
export async function notifyTopicMessage(args: {
  tenantId: string;
  topic: { id: string; name: string; isGeneral: boolean };
  channel: { id: string; name: string; emoji: string; audience: string };
  senderKey: string;
  /** The team member who wrote it (`owner | s:<id>`) — their own phones stay quiet. Null for members. */
  senderAuthorKey: string | null;
  senderName: string;
  storeName: string;
}): Promise<void> {
  try {
    if (!isAudience(args.channel.audience)) return;
    const [members, mutes, team] = await Promise.all([
      prisma.communityMember.findMany({ where: { tenantId: args.tenantId, status: "approved" }, select: { customerId: true } }),
      prisma.communityChannelMute.findMany({ where: { tenantId: args.tenantId, channelId: args.channel.id }, select: { participantKey: true } }),
      teamRecipients(args.tenantId),
    ]);
    const mutedKeys = new Set(mutes.map((m) => m.participantKey));
    const audience = topicPushAudience(members.map((m) => m.customerId), { senderKey: args.senderKey, mutedKeys });
    const due = audience.filter((id) => claimDmPushSlot(`${args.tenantId}:topic:${args.topic.id}:${id}`));
    const teamDue = new Set(
      teamPushAudience(team.map((r) => r.authorKey), { senderAuthorKey: args.senderAuthorKey, mutedKeys }).filter((k) =>
        claimDmPushSlot(`${args.tenantId}:topic:${args.topic.id}:team:${k}`),
      ),
    );
    if (due.length === 0 && teamDue.size === 0) return;
    const recipients = [
      ...(due.length > 0 ? await customerRecipients(args.tenantId, due) : []),
      ...team.filter((r) => teamDue.has(r.authorKey)).map(({ id, token, platform }) => ({ id, token, platform })),
    ];
    await send(
      args.tenantId,
      recipients,
      buildTopicPush({
        storeName: args.storeName,
        channel: args.channel,
        topic: args.topic,
        senderName: args.senderName,
        fromStore: args.senderKey === STORE_KEY,
      }),
    );
  } catch (e) {
    logFailure("topic", e);
  }
}

/** The approved members who can see the topic's channel (see canSeeChannel); none for a hidden one. */
async function audienceOf(tenantId: string, topicId: string): Promise<Array<{ customerId: string }>> {
  const topic = await prisma.communityTopic.findFirst({
    where: { tenantId, id: topicId },
    select: { channel: { select: { audience: true } } },
  });
  if (!isAudience(topic?.channel.audience ?? "everyone")) return [];
  return prisma.communityMember.findMany({
    where: { tenantId, status: "approved" },
    select: { customerId: true },
  });
}

export async function notifyDrop(args: { tenantId: string; topicId: string; headline: string; storeName: string; exceptKey?: string }): Promise<void> {
  try {
    const members = await audienceOf(args.tenantId, args.topicId);
    const ids = members.map((m) => m.customerId).filter((id) => customerKey(id) !== args.exceptKey);
    await send(args.tenantId, await customerRecipients(args.tenantId, ids), {
      title: args.storeName,
      body: `🔥 ${args.headline}`,
      data: { type: "drop", threadId: args.topicId },
    });
  } catch (e) {
    logFailure("drop", e);
  }
}

/**
 * One "group buy is open" push per round per store every 30 minutes, however
 * many staff press "Send to everyone" (each has their own rate limit). The
 * cards still post; only the repeat buzz is skipped. In-memory per instance,
 * like the DM throttle.
 */
const GROUP_BUY_PUSH_GAP_MS = 30 * 60 * 1000;
const lastGroupBuyPush = new Map<string, number>();

export function claimGroupBuyPushSlot(tenantId: string, roundId: string, now = Date.now()): boolean {
  const key = `${tenantId}:${roundId}`;
  const last = lastGroupBuyPush.get(key);
  if (last !== undefined && now - last < GROUP_BUY_PUSH_GAP_MS) return false;
  if (lastGroupBuyPush.size >= MAX_THROTTLE_ENTRIES) lastGroupBuyPush.clear();
  lastGroupBuyPush.set(key, now);
  return true;
}

/** "Send the group buy to everyone": one push per approved member, opening the first channel it landed in. */
export async function notifyGroupBuy(args: { tenantId: string; topicId: string; roundName: string; storeName: string }): Promise<void> {
  try {
    const members = await audienceOf(args.tenantId, args.topicId);
    await send(args.tenantId, await customerRecipients(args.tenantId, members.map((m) => m.customerId)), {
      title: args.storeName,
      body: `👥 ${args.roundName} is open. Join the group buy`,
      data: { type: "group_buy", threadId: args.topicId },
    });
  } catch (e) {
    logFailure("group_buy", e);
  }
}

/**
 * The order bot's push to the buyer (see order-bot.server.ts). Not throttled —
 * status updates are few and each one matters. Data carries the DM thread and
 * the order number so a tap opens the chat, or the order when the buyer isn't
 * in the community.
 */
export async function notifyOrderUpdate(args: {
  tenantId: string;
  customerId: string;
  conversationId: string;
  orderNumber: string;
  body: string;
  storeName: string;
}): Promise<void> {
  try {
    await send(args.tenantId, await customerRecipients(args.tenantId, [args.customerId], true), {
      title: args.storeName,
      body: args.body,
      data: { type: "order_update", threadId: args.conversationId, orderNumber: args.orderNumber },
    });
  } catch (e) {
    logFailure("order_update", e);
  }
}

/**
 * The store let these customers into the community (an approval, or the store
 * switching to open while they waited): tell their phones the chats are open.
 * Without it a shopper who signed up to a reviewed community only finds out by
 * reopening the app. Re-checked at send time like every member push. Tap → Chats.
 */
export async function notifyMembersApproved(args: { tenantId: string; customerIds: string[]; storeName: string }): Promise<void> {
  try {
    await send(args.tenantId, await customerRecipients(args.tenantId, args.customerIds), {
      title: args.storeName,
      body: `You're in! ${args.storeName}'s community chats are open. Come say hi.`,
      data: { type: "member_approved" },
    });
  } catch (e) {
    logFailure("member_approved", e);
  }
}

/**
 * Someone joined the community (open join, an approval, re-applying) or, in a
 * reviewed community, asked to: tell the store team's phones (owner + staff
 * holding `community`), so the owner sees "Ann Cruz has become a member of
 * MNM" the way a group chat announces a join. The team member who approved
 * them is skipped (they just did it). Once per member per event (a racing
 * double admission can't buzz twice). Tap → the member's profile.
 */
export async function notifyMemberJoined(args: {
  tenantId: string;
  storeName: string;
  customerId: string;
  displayName: string;
  event: "joined" | "applied";
  /** The approver (`owner | s:<id>`): their own phones aren't told. */
  exceptAuthorKey?: string | null;
}): Promise<void> {
  try {
    if (!claimDmPushSlot(`${args.tenantId}:${args.event}:${args.customerId}`)) return;
    const name = args.displayName.trim() || "A new member";
    const recipients = (await teamRecipients(args.tenantId))
      .filter((r) => !args.exceptAuthorKey || r.authorKey !== args.exceptAuthorKey)
      .map(({ id, token, platform }) => ({ id, token, platform }));
    await send(args.tenantId, recipients, {
      title: args.storeName,
      body:
        args.event === "joined"
          ? `🎉 ${name} has become a member of ${args.storeName}.`
          : `🙋 ${name} asked to join ${args.storeName}. Tap to review.`,
      data: { type: args.event === "joined" ? "member_joined" : "member_applied", customerId: args.customerId },
    });
  } catch (e) {
    logFailure("member_joined", e);
  }
}

/**
 * The safety bot hid a message: tell the store team's phones (owner + staff
 * holding `community`), at most once per store every 3 minutes. The payload
 * is only a pointer to the review queue — never the message.
 */
export async function notifySafetyFlag(args: { tenantId: string; storeName: string }): Promise<void> {
  try {
    if (!claimDmPushSlot(`${args.tenantId}:safety`)) return;
    await send(args.tenantId, await storeRecipients(args.tenantId), {
      title: args.storeName,
      body: "🛡 The safety bot hid a message that invited members to another group. Tap to review.",
      data: { type: "safety" },
    });
  } catch (e) {
    logFailure("safety", e);
  }
}

/**
 * The store decided a paid group-buy join request: tell the customer's phones.
 * Like order updates, it reaches them whether or not they're in the community —
 * it's about their own money. Tap → the store DM thread (or the group buy).
 */
export async function notifyGroupBuyJoinUpdate(args: {
  tenantId: string;
  customerId: string;
  conversationId: string | null;
  roundId: string;
  body: string;
  storeName: string;
}): Promise<void> {
  try {
    await send(args.tenantId, await customerRecipients(args.tenantId, [args.customerId], true), {
      title: args.storeName,
      body: args.body,
      data: { type: "gb_join_update", roundId: args.roundId, ...(args.conversationId ? { threadId: args.conversationId } : {}) },
    });
  } catch (e) {
    logFailure("gb_join_update", e);
  }
}

/** A paid join request is waiting: the store team members who hold `groupbuys`.
 *  The push is only a pointer — no amount, reference or receipt. */
export async function notifyGroupBuyJoinRequest(args: {
  tenantId: string;
  storeName: string;
  customerName: string;
  roundName: string;
  /** Overrides the default "paid to join" line (Paid Access: proof vs approval). */
  body?: string;
}): Promise<void> {
  try {
    await send(args.tenantId, await storeRecipients(args.tenantId, "groupbuys"), {
      title: args.storeName,
      body: args.body ?? `💳 ${firstName(args.customerName) || "A customer"} paid to join ${args.roundName}. Tap to review.`,
      data: { type: "gb_join_request" },
    });
  } catch (e) {
    logFailure("gb_join_request", e);
  }
}
