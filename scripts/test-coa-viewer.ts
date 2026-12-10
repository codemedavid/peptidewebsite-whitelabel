/**
 * COA card behaviour: what happens when a customer taps a lab report.
 *
 * Owners asked (Pepbabe, 2026-12-10) that a report with an uploaded certificate
 * PHOTO opens that photo, large, right on the page, instead of sending the
 * customer off to the lab's website. A report with only a link still opens the
 * link, and the link stays available as a secondary "verify" action inside the
 * viewer so stores that rely on the lab portal (k-glow) keep it.
 *
 *   src/lib/storefront/coa.ts
 *     coaCardAction(report)   — view the photo | open the link | inert
 *     coaViewerReview(report) — the report as the shared ReviewViewer's input
 *
 *   npm run test:coa-viewer
 */

import assert from "node:assert";

import { coaCardAction, coaViewerReview } from "../src/lib/storefront/coa";
import type { CoaReport } from "../src/storefront/types";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e instanceof Error ? e.message : String(e)}`);
  }
}

const report = (over: Partial<CoaReport> = {}): CoaReport => ({
  id: "r1",
  name: "Tirzepatide 30mg",
  lab: "Janoshik",
  date: "2026-11-04",
  purity: "99.9%",
  image: "",
  link: "",
  ...over,
});

const IMG = "https://ik.imagekit.io/x/tenant/pepbabe/coa.jpg";
const LINK = "https://verify.janoshik.com/abc";

console.log("\nCOA card action\n");

check("a photo opens in the on-page viewer, not the lab website", () => {
  const a = coaCardAction(report({ image: IMG, link: LINK }));
  assert.equal(a.kind, "view");
  assert.equal(a.kind === "view" && a.image, IMG);
});

check("the lab link rides along as a secondary verify link", () => {
  const a = coaCardAction(report({ image: IMG, link: LINK }));
  assert.equal(a.kind === "view" && a.verifyHref, LINK);
});

check("a photo with no link has no verify link", () => {
  const a = coaCardAction(report({ image: IMG }));
  assert.equal(a.kind === "view" && a.verifyHref, "");
});

check("a link-only report still opens the link", () => {
  assert.deepEqual(coaCardAction(report({ link: LINK })), { kind: "link", href: LINK });
});

check("a report with neither is inert", () => {
  assert.deepEqual(coaCardAction(report()), { kind: "none" });
});

check("whitespace-only fields count as empty", () => {
  assert.deepEqual(coaCardAction(report({ image: "  ", link: " " })), { kind: "none" });
});

console.log("\nCOA viewer model\n");

check("maps the report onto the viewer: lab, name, purity, photo", () => {
  const r = coaViewerReview(report({ image: IMG }));
  assert.equal(r.image, IMG);
  assert.equal(r.title, "Tirzepatide 30mg");
  assert.equal(r.headline, "Janoshik");
  assert.match(r.subtitle, /99\.9%/);
});

check("a report with no lab falls back to a generic headline", () => {
  assert.equal(coaViewerReview(report({ lab: "", image: IMG })).headline, "Lab Report");
});

check("purity and date join; blanks are skipped", () => {
  assert.equal(coaViewerReview(report({ purity: "", date: "", image: IMG })).subtitle, "");
  assert.equal(coaViewerReview(report({ purity: "99.9%", date: "", image: IMG })).subtitle, "Purity 99.9%");
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
