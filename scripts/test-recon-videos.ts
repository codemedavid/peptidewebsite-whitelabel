/**
 * Gate for Reconstitution Videos + the checkout Needle Size choice.
 *
 * Runs the REAL pure cores (no DB, no React):
 *   src/lib/storefront/recon-videos.ts   link parsing, normalizer, share links
 *   src/lib/storefront/needle-choice.ts  config normalizer, inch labels, server stamp
 *
 *   npm run test:recon-videos
 */

import assert from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  findVideoIndexByLinkKey,
  normalizeReconPage,
  normalizeReconVideos,
  parseVideoHash,
  parseVideoUrl,
  videoHash,
  videoLinkKeys,
  videoPath,
  videoShareUrl,
  videosForProduct,
  videoUploadError,
  safeVideoFileName,
  DEFAULT_RECON_PAGE,
  MAX_VIDEO_UPLOAD_BYTES,
} from "../src/lib/storefront/recon-videos";
import {
  mmToInchLabel,
  normalizeNeedleChoice,
  resolveNeedleForOrder,
} from "../src/lib/storefront/needle-choice";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}

console.log("\nVideo link parsing");
check("youtube watch link → nocookie embed + free thumbnail", () => {
  const e = parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10");
  assert.equal(e?.provider, "youtube");
  assert.ok(e?.embedUrl.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"));
  assert.equal(e?.thumbnail, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  assert.equal(e?.vertical, false);
});
check("youtu.be short link without a scheme still works", () => {
  assert.equal(parseVideoUrl("youtu.be/dQw4w9WgXcQ")?.provider, "youtube");
});
check("youtube shorts are vertical", () => {
  assert.equal(parseVideoUrl("https://youtube.com/shorts/dQw4w9WgXcQ")?.vertical, true);
});
check("vimeo, tiktok, drive, facebook, mp4 all recognised", () => {
  assert.equal(parseVideoUrl("https://vimeo.com/123456789")?.provider, "vimeo");
  const tt = parseVideoUrl("https://www.tiktok.com/@shop/video/7212345678901234567");
  assert.equal(tt?.provider, "tiktok");
  assert.equal(tt?.vertical, true);
  assert.equal(parseVideoUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view")?.embedUrl, "https://drive.google.com/file/d/1AbCdEfGhIjKlMn/preview");
  assert.equal(parseVideoUrl("https://www.facebook.com/shop/videos/123")?.provider, "facebook");
  assert.equal(parseVideoUrl("https://ik.imagekit.io/x/recon.mp4")?.provider, "file");
});
check("unknown http(s) site degrades to a plain link card", () => {
  const e = parseVideoUrl("https://example.com/watch/1");
  assert.equal(e?.provider, "link");
  assert.equal(e?.embedUrl, "");
});
check("javascript:, data: and garbage are refused", () => {
  assert.equal(parseVideoUrl("javascript:alert(1)"), null);
  assert.equal(parseVideoUrl("data:text/html,hi"), null);
  assert.equal(parseVideoUrl("not a link"), null);
  assert.equal(parseVideoUrl(""), null);
});

console.log("\nNormalizer");
check("drops rows with unsafe links, keeps order, fills titles", () => {
  const out = normalizeReconVideos([
    { id: "a", title: "BPC-157", url: "https://youtu.be/dQw4w9WgXcQ", productIds: ["p1", "p1", 5] },
    { id: "b", title: "Bad", url: "javascript:alert(1)" },
    { title: "", url: "https://vimeo.com/123456789" },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].productIds, ["p1"]);
  assert.equal(out[1].title, "Reconstitution video");
  assert.ok(out[1].id);
});
check("duplicate ids are re-issued", () => {
  const out = normalizeReconVideos([
    { id: "x", url: "https://youtu.be/dQw4w9WgXcQ" },
    { id: "x", url: "https://youtu.be/aaaaaaaaaaa" },
  ]);
  assert.notEqual(out[0].id, out[1].id);
});
check("non-array input → []", () => assert.deepEqual(normalizeReconVideos({}), []));
check("page copy: defaults when never set, blank intro allowed", () => {
  assert.deepEqual(normalizeReconPage(undefined), DEFAULT_RECON_PAGE);
  const p = normalizeReconPage({ title: "", intro: "", safety: ["  one  ", "", "two"] });
  assert.equal(p.title, DEFAULT_RECON_PAGE.title);
  assert.equal(p.intro, "");
  assert.deepEqual(p.safety, ["one", "two"]);
});
check("videosForProduct filters by connection", () => {
  const v = normalizeReconVideos([
    { id: "a", url: "https://youtu.be/dQw4w9WgXcQ", productIds: ["p1"] },
    { id: "b", url: "https://youtu.be/aaaaaaaaaaa", productIds: ["p2"] },
  ]);
  assert.deepEqual(videosForProduct(v, "p2").map((x) => x.id), ["b"]);
});

console.log("\nShare links");
check("keys are unique slugs of the title", () => {
  assert.deepEqual(videoLinkKeys([{ title: "BPC-157 5mg" }, { title: "BPC-157 5mg" }]), ["bpc-157-5mg", "bpc-157-5mg-2"]);
});
check("path / hash / absolute url", () => {
  assert.equal(videoPath("bpc-157"), "/videos/bpc-157");
  assert.equal(videoHash("bpc-157"), "#videos/bpc-157");
  assert.equal(videoShareUrl("https://slim.pepweb.store/", "bpc-157"), "https://slim.pepweb.store/videos/bpc-157");
  assert.equal(videoShareUrl("", "bpc-157"), "/videos/bpc-157");
});
check("hash parsing", () => {
  assert.equal(parseVideoHash("#videos/bpc-157"), "bpc-157");
  assert.equal(parseVideoHash("#videos"), null);
  assert.equal(parseVideoHash("#protocols/bpc"), null);
});
check("lookup tolerates case-mangled keys, -1 when gone", () => {
  const list = [{ title: "Tirzepatide 10mg" }];
  assert.equal(findVideoIndexByLinkKey(list, "tirzepatide-10mg"), 0);
  assert.equal(findVideoIndexByLinkKey(list, "Tirzepatide-10MG"), 0);
  assert.equal(findVideoIndexByLinkKey(list, "gone"), -1);
});

console.log("\nNeedle choice");
check("junk config → defaults (off, 8mm + 13mm)", () => {
  const c = normalizeNeedleChoice("nope");
  assert.equal(c.enabled, false);
  assert.deepEqual(c.options.map((o) => o.lengthMm), [8, 12.7]);
});
check("out-of-range lengths are dropped; no options = disabled", () => {
  const c = normalizeNeedleChoice({ enabled: true, options: [{ label: "huge", lengthMm: 99 }] });
  assert.equal(c.options.length, 0);
  assert.equal(c.enabled, false);
});
check("photo must be https", () => {
  assert.equal(normalizeNeedleChoice({ photoUrl: "javascript:x" }).photoUrl, undefined);
  assert.ok(normalizeNeedleChoice({ photoUrl: "https://ik.imagekit.io/a.jpg" }).photoUrl);
});
check("inch labels", () => {
  assert.equal(mmToInchLabel(12.7), "1/2 in");
  assert.equal(mmToInchLabel(8), "5/16 in");
  assert.equal(mmToInchLabel(25.4), "1 in");
});
const live = { enabled: true, required: true, options: [{ id: "8mm", label: "8 mm", lengthMm: 8 }, { id: "13mm", label: "1/2 inch (13 mm)", lengthMm: 12.7 }] };
check("server stamps the OWNER's label from the id", () => {
  assert.deepEqual(resolveNeedleForOrder(live, true, "13mm"), { ok: true, needle: "1/2 inch (13 mm)" });
});
check("required + missing/invented → rejected", () => {
  assert.equal(resolveNeedleForOrder(live, true, undefined).ok, false);
  assert.equal(resolveNeedleForOrder(live, true, "<b>99mm</b>").ok, false);
});
check("optional + missing → no needle", () => {
  assert.deepEqual(resolveNeedleForOrder({ ...live, required: false }, true, ""), { ok: true, needle: null });
});
check("not entitled or disabled → ignored, never blocks", () => {
  assert.deepEqual(resolveNeedleForOrder(live, false, "8mm"), { ok: true, needle: null });
  assert.deepEqual(resolveNeedleForOrder({ ...live, enabled: false }, true, ""), { ok: true, needle: null });
});

console.log("\nVideo file upload");
check("ImageKit-hosted .mp4 plays as a file and gets a free ImageKit thumbnail", () => {
  const e = parseVideoUrl("https://ik.imagekit.io/acme/tenant/slim/videos/recon_ab12.mp4");
  assert.equal(e?.provider, "file");
  assert.equal(e?.thumbnail, "https://ik.imagekit.io/acme/tenant/slim/videos/recon_ab12.mp4/ik-thumbnail.jpg");
});
check("a non-ImageKit .mp4 gets no invented thumbnail", () => {
  assert.equal(parseVideoUrl("https://cdn.example.com/a.mp4")?.thumbnail, null);
});
check("upload validation accepts a normal phone video", () => {
  assert.equal(videoUploadError({ name: "IMG_1234.MOV", type: "video/quicktime", size: 40 * 1024 * 1024 }), null);
  assert.equal(videoUploadError({ name: "clip.mp4", type: "", size: 1024 }), null);
});
check("upload validation refuses non-video, empty and oversized files", () => {
  assert.ok(videoUploadError({ name: "guide.pdf", type: "application/pdf", size: 1024 }));
  assert.ok(videoUploadError({ name: "x.mp4", type: "video/mp4", size: 0 }));
  assert.ok(videoUploadError({ name: "x.mp4", type: "video/mp4", size: MAX_VIDEO_UPLOAD_BYTES + 1 }));
});
check("uploaded file names are made safe and keep a video extension", () => {
  assert.equal(safeVideoFileName("My Tirz video!!.MOV"), "my-tirz-video.mov");
  assert.equal(safeVideoFileName("../../etc/passwd"), "etc-passwd.mp4");
  assert.equal(safeVideoFileName(""), "video.mp4");
});

console.log("\nWiring");
const root = join(__dirname, "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
check("SPA router knows #videos/<key> and seeds the server-route key", () => {
  const app = read("src/storefront/StorefrontApp.tsx");
  assert.ok(app.includes("parseVideoHash(h)"));
  assert.ok(/initialVideoKey \? "videos"/.test(app));
});
check("/videos/[slug] route exists, gates on the grant and emits openGraph", () => {
  const f = "src/app/(tenant)/(storefront)/videos/[slug]/page.tsx";
  assert.ok(existsSync(join(root, f)));
  const src = read(f);
  assert.ok(src.includes("FEATURES.STORE_RECON_VIDEOS") && src.includes("openGraph"));
});
check("storefront layout treats /videos/ as SPA-shaped", () => {
  assert.ok(read("src/app/(tenant)/(storefront)/layout.tsx").includes('pathname.startsWith("/videos/")'));
});
check("both order paths stamp the needle server-side", () => {
  const orders = read("src/actions/orders.ts");
  assert.equal((orders.match(/await stampNeedle\(/g) ?? []).length, 2);
});
check("save actions re-check the operator grant", () => {
  const actions = read("src/actions/info-hub.ts");
  assert.ok(actions.includes("FEATURES.STORE_RECON_VIDEOS") && actions.includes("FEATURES.STORE_NEEDLE_CHOICE"));
});
check("video upload auth is staff + grant gated and tenant-folder scoped", () => {
  const actions = read("src/actions/info-hub.ts");
  const fn = actions.slice(actions.indexOf("export async function getReconVideoUploadAuthAction"));
  assert.ok(fn.includes('requireStaffPermission("videos")'));
  assert.ok(fn.includes("FEATURES.STORE_RECON_VIDEOS"));
  assert.ok(fn.includes("getTenantUploadAuth(ctx.tenantId)"));
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
