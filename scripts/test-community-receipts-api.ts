/**
 * Integration gate for WhatsApp-style DM receipts, presence ("online / last
 * seen") and the store team's "X has become a member" push. Same harness as
 * test-community-api.ts: the REAL route handlers against in-process PGlite,
 * pushes captured by a local server.
 *
 *   npm run test:community-receipts
 */
import assert from "node:assert";
import { execSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

process.env.DATABASE_URL = "postgresql://blocked:blocked@127.0.0.1:1/pglite-only";
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.NEXT_PUBLIC_ROOT_DOMAIN = "pepweb.store";
process.env.TENANT_ADMIN_SECRET = "test-secret";
delete process.env.EXPO_ACCESS_TOKEN;
delete process.env.IMAGEKIT_PRIVATE_KEY;

import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password-hash";
import { peerReceipts, receiptFor } from "../src/lib/community/receipts";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Params = Record<string, string>;
type Handler = (req: Request, ctx: { params: Promise<Params> }) => Promise<Response>;

let passed = 0;
let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}

const pushed: Json[] = [];
function startPushCapture(): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const messages = JSON.parse(raw) as Json[];
      pushed.push(...messages);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: messages.map(() => ({ status: "ok" })) }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function main() {
  console.log("\nreceipts (pure)");
  await test("delivered never trails read", () => {
    const seen = new Date("2026-12-01T03:00:00Z");
    const read = new Date("2026-12-01T03:05:00Z");
    assert.deepEqual(peerReceipts(seen, read), { deliveredAt: read.toISOString(), readAt: read.toISOString() });
    assert.deepEqual(peerReceipts(null, null), { deliveredAt: null, readAt: null });
    assert.equal(receiptFor("2026-12-01T03:01:00Z", peerReceipts(seen, null)), "sent");
  });

  const capture = await startPushCapture();
  process.env.MOBILE_PUSH_ENDPOINT_OVERRIDE = `http://127.0.0.1:${(capture.address() as AddressInfo).port}/`;
  const ddl = execSync(`npx prisma migrate diff --from-empty --to-schema-datamodel "${path.join(process.cwd(), "prisma", "schema.prisma")}" --script`, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const pg = new PGlite();
  await pg.exec(ddl);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = new PrismaClient({ adapter: new PrismaPGlite(pg) as any });
  (globalThis as { prisma?: PrismaClient }).prisma = db;

  const V1 = "../src/app/api/mobile/v1";
  const h = async (p: string, method: string) => (await import(`${V1}/${p}`))[method] as Handler;
  const login = await h("auth/login/route", "POST");
  const devices = await h("devices/route", "POST");
  const inbox = await h("community/inbox/route", "GET");
  const messagesGet = await h("community/threads/[type]/[id]/messages/route", "GET");
  const messagesPost = await h("community/threads/[type]/[id]/messages/route", "POST");
  const readPost = await h("community/threads/[type]/[id]/read/route", "POST");
  const dms = await h("community/dms/route", "POST");
  const review = await h("community/members/[customerId]/review/route", "POST");
  const flushAfter = (globalThis as unknown as { __flushAfter: () => Promise<void> }).__flushAfter;
  // Imported after the PGlite client is installed (a top-level import would bind the blocked DATABASE_URL).
  const { forgetPresenceStamps } = await import("../src/lib/community/presence.server");

  // ── seed: MNM (open community) + Rev (reviewed) ─────────────────────────
  const fCommunity = await db.feature.create({ data: { key: "mobile.community" } });
  const plan = await db.plan.create({ data: { key: "growth", name: "Growth" } });
  const mkTenant = async (slug: string, name: string, join: "open" | "approval") => {
    const t = await db.tenant.create({
      data: {
        slug,
        name,
        status: "active",
        planId: plan.id,
        storeAdminEmail: `owner@${slug}.test`,
        storeAdminPasswordHash: hashPassword("owner-pass"),
        featureOverrides: { create: [{ featureId: fCommunity.id, enabled: true }] },
      },
    });
    await db.branding.create({ data: { tenantId: t.id, config: { name, communityJoin: join } } });
    return t;
  };
  const M = await mkTenant("mnm", "MNM", "open");
  const R = await mkTenant("rev", "Rev Store", "approval");
  const mkCustomer = (tenantId: string, email: string, name: string) =>
    db.storefrontCustomer.create({ data: { tenantId, email, name, passwordHash: hashPassword("pw-pass") } });
  const ann = await mkCustomer(M.id, "ann@buyer.test", "Ann Cruz");
  const bob = await mkCustomer(M.id, "bob@buyer.test", "Bob Reyes");
  const ria = await mkCustomer(R.id, "ria@buyer.test", "Ria Santos");

  const req = (method: string, url: string, token?: string, body?: unknown) =>
    new Request(`https://app.pepweb.store/api/mobile/v1${url}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function call(handler: Handler, r: Request, params: Params = {}) {
    const res = await handler(r, { params: Promise.resolve(params) });
    return { status: res.status, json: (await res.json()) as Json };
  }
  let ip = 0;
  const token = async (email: string, store?: string) => {
    (globalThis as { __testClientIp?: string }).__testClientIp = `198.51.100.${++ip}`;
    const r = await call(login, req("POST", "/auth/login", undefined, { email, password: email.startsWith("owner") ? "owner-pass" : "pw-pass", ...(store ? { store } : {}) }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.data.accessToken as string;
  };
  const joinPushes = () => pushed.filter((p) => p.data?.type === "member_joined" || p.data?.type === "member_applied");

  // The owners' phones are registered before anyone joins.
  const ownerM = await token("owner@mnm.test");
  const ownerR = await token("owner@rev.test");
  assert.equal((await call(devices, req("POST", "/devices", ownerM, { expoPushToken: "ExponentPushToken[mnm-owner-0001]", platform: "ios", newOrders: true }))).status, 200);
  assert.equal((await call(devices, req("POST", "/devices", ownerR, { expoPushToken: "ExponentPushToken[rev-owner-0001]", platform: "ios", newOrders: true }))).status, 200);
  await flushAfter();
  pushed.length = 0;

  console.log("\nmember joined push");
  const annTok = await token("ann@buyer.test");
  await test("an open-community sign-in tells the owner '<name> has become a member of MNM'", async () => {
    assert.equal((await call(inbox, req("GET", "/community/inbox", annTok))).status, 200);
    await flushAfter();
    const joins = joinPushes();
    assert.equal(joins.length, 1, JSON.stringify(pushed));
    assert.equal(joins[0].to, "ExponentPushToken[mnm-owner-0001]");
    assert.equal(joins[0].title, "MNM");
    assert.match(joins[0].body, /Ann Cruz has become a member of MNM\./);
    assert.deepEqual(joins[0].data, { type: "member_joined", customerId: ann.id });
  });
  await test("the same member signing in again is not announced twice", async () => {
    pushed.length = 0;
    await call(inbox, req("GET", "/community/inbox", annTok));
    await token("ann@buyer.test");
    await flushAfter();
    assert.equal(joinPushes().length, 0);
  });
  await test("a reviewed community announces the application, then the approval to the rest of the team", async () => {
    pushed.length = 0;
    await token("ria@buyer.test");
    await flushAfter();
    const applied = joinPushes();
    assert.equal(applied.length, 1);
    assert.equal(applied[0].to, "ExponentPushToken[rev-owner-0001]");
    assert.match(applied[0].body, /Ria Santos asked to join Rev Store\. Tap to review\./);
    assert.equal(applied[0].data.type, "member_applied");
    pushed.length = 0;
    const r = await call(review, req("POST", `/community/members/${ria.id}/review`, ownerR, { approve: true }), { customerId: ria.id });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await flushAfter();
    assert.equal(joinPushes().length, 0, "the owner who approved isn't told about their own approval");
  });
  await test("join pushes never name another store's members", async () => {
    const all = pushed.concat().filter((p) => p.to === "ExponentPushToken[rev-owner-0001]");
    assert.ok(all.every((p) => !String(p.body).includes("Ann")));
  });

  console.log("\nDM receipts + presence");
  const bobTok = await token("bob@buyer.test");
  await call(inbox, req("GET", "/community/inbox", bobTok));
  await flushAfter();
  const open = await call(dms, req("POST", "/community/dms", annTok, { peerKey: `c:${bob.id}` }));
  assert.equal(open.status, 200, JSON.stringify(open.json));
  const convId = open.json.data.conversationId as string;
  assert.ok(convId, JSON.stringify(open.json));
  const dmMessages = (tok: string) => call(messagesGet, req("GET", `/community/threads/dm/${convId}/messages`, tok), { type: "dm", id: convId });

  // Bob's app goes quiet: his last stamp is in the past.
  const longAgo = new Date(Date.now() - 10 * 60_000);
  await db.communityPresence.updateMany({ where: { tenantId: M.id, participantKey: `c:${bob.id}` }, data: { lastSeenAt: longAgo } });
  const sent = await call(messagesPost, req("POST", `/community/threads/dm/${convId}/messages`, annTok, { clientId: "rcpt-1", kind: "text", body: "Hi Bob!" }), { type: "dm", id: convId });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  const createdAt = (sent.json.data.message ?? sent.json.data).createdAt as string;

  await test("while Bob is offline: one tick, and Ann's header says when he was last seen", async () => {
    const r = await dmMessages(annTok);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const t = r.json.data.thread;
    assert.equal(receiptFor(createdAt, t.receipts), "sent");
    assert.equal(t.peerLastSeenAt, longAgo.toISOString());
    const row = (await call(inbox, req("GET", "/community/inbox", annTok))).json.data.conversations.find((c: Json) => c.id === convId);
    assert.equal(row.receipt, "sent");
  });
  await test("Bob's app fetches (opens the app): two ticks, not yet coloured", async () => {
    forgetPresenceStamps();
    assert.equal((await call(inbox, req("GET", "/community/inbox", bobTok))).status, 200);
    await flushAfter();
    const presence = await db.communityPresence.findFirst({ where: { tenantId: M.id, participantKey: `c:${bob.id}` } });
    assert.ok(presence && presence.lastSeenAt.toISOString() >= createdAt, "his visit stamped presence after the message");
    const t = (await dmMessages(annTok)).json.data.thread;
    assert.equal(receiptFor(createdAt, t.receipts), "delivered");
    const row = (await call(inbox, req("GET", "/community/inbox", annTok))).json.data.conversations.find((c: Json) => c.id === convId);
    assert.equal(row.receipt, "delivered");
  });
  await test("Bob reads it: the ticks turn coloured", async () => {
    const r = await call(readPost, req("POST", `/community/threads/dm/${convId}/read`, bobTok, { at: createdAt }), { type: "dm", id: convId });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const t = (await dmMessages(annTok)).json.data.thread;
    assert.equal(receiptFor(createdAt, t.receipts), "read");
    const row = (await call(inbox, req("GET", "/community/inbox", annTok))).json.data.conversations.find((c: Json) => c.id === convId);
    assert.equal(row.receipt, "read");
  });
  await test("Bob's own view: no tick on Ann's message preview, and Ann shows as online", async () => {
    const row = (await call(inbox, req("GET", "/community/inbox", bobTok))).json.data.conversations.find((c: Json) => c.id === convId);
    assert.equal(row.receipt, null, "the last message isn't Bob's");
    assert.ok(row.peerLastSeenAt, "Ann's app has reached the store");
  });
  await test("polls carry the receipts too (the ticks update live)", async () => {
    const first = (await dmMessages(annTok)).json.data;
    const poll = await call(messagesGet, req("GET", `/community/threads/dm/${convId}/messages?after=${encodeURIComponent(first.pollCursor)}`, annTok), { type: "dm", id: convId });
    assert.equal(poll.status, 200);
    assert.equal(receiptFor(createdAt, poll.json.data.thread.receipts), "read");
  });
  await test("topics carry no receipts (one tick in channels)", async () => {
    const box = (await call(inbox, req("GET", "/community/inbox", annTok))).json.data;
    const topicId = box.channels[0]?.generalTopicId;
    if (!topicId) return;
    const r = await call(messagesGet, req("GET", `/community/threads/topic/${topicId}/messages`, annTok), { type: "topic", id: topicId });
    assert.equal(r.json.data.thread.receipts, undefined);
  });
  await test("presence is tenant-scoped: another store never sees MNM's rows", async () => {
    assert.equal(await db.communityPresence.count({ where: { tenantId: R.id, participantKey: `c:${bob.id}` } }), 0);
  });

  capture.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
