/**
 * Wiring gate for the app's info-hub store-admin screens (Reconstitution
 * Videos, Needle size choice, protocol detail fields, review before/after).
 * Source checks only; the pure rules live in mobile/scripts/test-info-hub-admin.ts.
 *
 *   npx tsx scripts/test-mobile-info-hub-screens.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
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

console.log("app info-hub screens (wiring)");

test("menu views open native screens, registered in the router", () => {
  const views = src("mobile/src/features/admin/native-views.ts");
  assert.match(views, /videos: "\/manage\/videos"/);
  assert.match(views, /needle: "\/manage\/needle"/);
  const layout = src("mobile/src/app/(app)/_layout.tsx");
  assert.match(layout, /name="manage\/videos"/);
  assert.match(layout, /name="manage\/needle"/);
  assert.ok(existsSync(join(ROOT, "mobile/src/app/(app)/manage/videos.tsx")));
  assert.ok(existsSync(join(ROOT, "mobile/src/app/(app)/manage/needle.tsx")));
});

test("each screen follows the operator grant and saves through the website action", () => {
  const videos = src("mobile/src/app/(app)/manage/videos.tsx");
  assert.match(videos, /reconVideosEntitled === true/);
  assert.match(videos, /useSetupSave\("saveReconVideosAction"\)/);
  const needle = src("mobile/src/app/(app)/manage/needle.tsx");
  assert.match(needle, /needleChoiceEntitled === true/);
  assert.match(needle, /useSetupSave\("saveNeedleChoiceAction"\)/);
});

test("not granted = invisible: the menu drops the view and a stale link bounces to More", () => {
  const vis = src("src/storefront/visibility.ts");
  assert.match(vis, /videos: \(b\) => b\.reconVideosEntitled === true/);
  assert.match(vis, /needle: \(b\) => b\.needleChoiceEntitled === true/);
  assert.match(src("src/storefront/admin/admin-nav.ts"), /isAdminViewVisible\(brand, item\.view\)/);
  for (const file of ["videos", "needle"]) {
    const screen = src(`mobile/src/app/(app)/manage/${file}.tsx`);
    assert.match(screen, /<Redirect href="\/more" \/>/, file);
    assert.doesNotMatch(screen, /isn't available/, file);
  }
});

test("video upload: signed by the website, folder check forwarded to ImageKit", () => {
  const upload = src("mobile/src/features/admin/content/video-upload.ts");
  assert.match(upload, /"getReconVideoUploadAuthAction"/);
  assert.match(upload, /checks: auth\.checks/);
  assert.match(upload, /folder: auth\.folder/);
  assert.match(upload, /appVideoError/);
});

test("protocol details: only with the grant, and never dropped without it", () => {
  const proto = src("mobile/src/features/admin/content/ProtocolEditor.tsx");
  assert.match(proto, /\.\.\.initial,/);
  assert.match(proto, /\.\.\.\(detailsEnabled \? detailsPayload\(details\) : \{\}\)/);
  assert.match(src("mobile/src/app/(app)/manage/protocols.tsx"), /detailsEnabled=\{brand\.protocolDetailsEntitled === true\}/);
});

test("reviews: before photo + progress line saved, other fields kept", () => {
  const review = src("mobile/src/features/admin/content/ReviewEditor.tsx");
  assert.match(review, /\.\.\.initial,/);
  assert.match(review, /beforeImage: beforeImage \|\| undefined/);
  assert.match(review, /progress: progress\.trim\(\) \|\| undefined/);
});

test("server: the three actions are on the app bridge allowlist", () => {
  const bridge = src("src/lib/mobile/admin-bridge.ts");
  for (const fn of ["saveReconVideosAction", "getReconVideoUploadAuthAction", "saveNeedleChoiceAction"]) {
    assert.match(bridge, new RegExp(`${fn}: infoHub\\.${fn}`));
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
