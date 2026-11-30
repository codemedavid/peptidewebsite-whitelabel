// Info-hub store-admin screens in the app: Reconstitution Videos, Needle size
// choice, protocol detail fields and review before/after. Pure rules (screen wiring: scripts/test-mobile-info-hub-screens.ts at the repo root).
// Run: npx tsx scripts/test-info-hub-admin.ts (from mobile/)
import assert from "node:assert/strict";
import {
  DEFAULT_NEEDLE_CHOICE,
  DEFAULT_RECON_PAGE,
  MAX_APP_VIDEO_BYTES,
  appVideoError,
  detailsDraft,
  detailsPayload,
  linesOf,
  mmToInchLabel,
  needleBarFractions,
  needleOptionError,
  normalizeVideoUrl,
  providerLabel,
  readNeedleChoice,
  readReconPage,
  readReconVideos,
  videoLinkKeys,
  videoProvider,
  videoShareUrl,
} from "../src/features/admin/content/info-hub";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${e instanceof Error ? e.message : String(e)}`);
  }
}

console.log("info-hub admin (app)");

test("video links: provider by host, unsafe or junk refused", () => {
  assert.equal(videoProvider("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube");
  assert.equal(videoProvider("youtu.be/dQw4w9WgXcQ"), "youtube");
  assert.equal(videoProvider("https://youtube.com/shorts/dQw4w9WgXcQ"), "youtube");
  assert.equal(videoProvider("https://vimeo.com/123456"), "vimeo");
  assert.equal(videoProvider("https://fb.watch/abc"), "facebook");
  assert.equal(videoProvider("https://m.facebook.com/reel/123"), "facebook");
  assert.equal(videoProvider("https://www.tiktok.com/@a/video/123"), "tiktok");
  assert.equal(videoProvider("https://drive.google.com/file/d/abc/view"), "drive");
  assert.equal(videoProvider("https://ik.imagekit.io/x/videos/recon.MOV"), "file");
  assert.equal(videoProvider("https://example.com/how-to"), "link");
  assert.equal(videoProvider("javascript:alert(1)"), null);
  assert.equal(videoProvider("not a link"), null);
  assert.equal(videoProvider(""), null);
  assert.equal(providerLabel("file"), "Video file");
});

test("a bare link gets https, like the website", () => {
  assert.equal(normalizeVideoUrl("youtu.be/abc"), "https://youtu.be/abc");
  assert.equal(normalizeVideoUrl("  https://vimeo.com/1 "), "https://vimeo.com/1");
  assert.equal(normalizeVideoUrl("ftp://x.com/a"), null);
});

test("share links: same keys as the website (title slug, -2 on repeats)", () => {
  assert.deepEqual(videoLinkKeys(["Tirz Recon", "Tirz Recon", "", "Ça va!"]), ["tirz-recon", "tirz-recon-2", "protocol", "ca-va"]);
  assert.equal(videoShareUrl("https://slim.pepweb.store/", "tirz-recon"), "https://slim.pepweb.store/videos/tirz-recon");
});

test("saved videos read leniently; rows without a link are skipped", () => {
  const rows = readReconVideos([
    { id: "v1", title: "Mix", url: "https://youtu.be/a", productIds: ["p1", 7], note: "2ml" },
    { id: "v2", title: "No link" },
    "junk",
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { id: "v1", title: "Mix", url: "https://youtu.be/a", productIds: ["p1"], note: "2ml" });
  assert.deepEqual(readReconVideos(undefined), []);
});

test("page copy falls back to the website defaults", () => {
  assert.deepEqual(readReconPage(undefined), DEFAULT_RECON_PAGE);
  assert.deepEqual(readReconPage({ title: "Guides", intro: "", safety: ["a"] }), { title: "Guides", intro: "", safety: ["a"] });
  assert.equal(DEFAULT_RECON_PAGE.safety.length, 5);
});

test("lines: one per line, trimmed, blanks dropped", () => {
  assert.deepEqual(linesOf("a\n\n  b \n"), ["a", "b"]);
  assert.deepEqual(linesOf(""), []);
});

test("needle: defaults, bad sizes, inch labels, to-scale bars", () => {
  const d = readNeedleChoice(undefined);
  assert.equal(d.enabled, false);
  assert.deepEqual(d, DEFAULT_NEEDLE_CHOICE);
  assert.deepEqual(d.options.map((o) => o.lengthMm), [8, 12.7]);
  const r = readNeedleChoice({ enabled: true, required: false, label: "Pick", help: "", options: [{ id: "a", label: "8 mm", lengthMm: 8 }], photoUrl: "https://ik.imagekit.io/n.jpg" });
  assert.equal(r.required, false);
  assert.equal(r.photoUrl, "https://ik.imagekit.io/n.jpg");
  assert.equal(mmToInchLabel(8), "5/16 in");
  assert.equal(mmToInchLabel(12.7), "1/2 in");
  assert.equal(needleOptionError({ label: "x", lengthMm: 1 }), "Length must be 2 to 40 mm.");
  assert.equal(needleOptionError({ label: "", lengthMm: 8 }), "Give this size a name.");
  assert.equal(needleOptionError({ label: "8 mm", lengthMm: 8 }), null);
  assert.deepEqual(needleBarFractions([8, 12.7]).map((f) => Math.round(f * 100)), [63, 100]);
  assert.deepEqual(needleBarFractions([]), []);
});

test("video files: phone formats pass, too big or not a video refused", () => {
  assert.equal(appVideoError({ size: 40e6, mimeType: "video/quicktime", name: "IMG_1.MOV" }), null);
  assert.equal(appVideoError({ size: 40e6, mimeType: null, name: "clip.mp4" }), null);
  assert.equal(appVideoError({ size: null, mimeType: "video/mp4", name: "x" }), null);
  assert.ok(/100 MB/.test(appVideoError({ size: MAX_APP_VIDEO_BYTES + 1, mimeType: "video/mp4", name: "x.mp4" }) ?? ""));
  assert.ok(/video/.test(appVideoError({ size: 10, mimeType: "image/jpeg", name: "a.jpg" }) ?? ""));
});

test("protocol details: row → editable text → website fields", () => {
  const draft = detailsDraft({ summary: "Weekly", steps: ["Wipe", "Draw"], precautions: [], storageAfter: "Fridge", photo: "https://x/p.jpg" });
  assert.deepEqual(draft, { summary: "Weekly", overview: "", steps: "Wipe\nDraw", precautions: "", storageAfter: "Fridge", photo: "https://x/p.jpg" });
  assert.deepEqual(detailsPayload({ ...draft, precautions: "Not if pregnant\n\n" }), {
    summary: "Weekly",
    overview: "",
    steps: ["Wipe", "Draw"],
    precautions: ["Not if pregnant"],
    storageAfter: "Fridge",
    photo: "https://x/p.jpg",
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
