/**
 * COA (Lab Reports) pure core.
 *
 * A store's lab reports (branding.config.coaReports) are edited in the
 * storefront #admin and persisted server-side — the DB-persistence fix for the
 * bug where COA reports lived only in the editing browser's localStorage and so
 * never reached other devices/customers (a fresh device always fell back to the
 * generic SEED_COA_REPORTS samples). This module is the single sanitizer the
 * server save action (saveCoaReportsAction) runs at the trust boundary before
 * writing untrusted client input into `branding.config.coaReports`.
 *
 * Pure module (no DB, no Next runtime, no browser). Covered by scripts/test-coa.ts.
 */

import type { CoaReport, Review } from "@/storefront/types";
import { safeHttpUrl } from "@/lib/storefront/hero-links";

/** Hard caps so a malformed/hostile blob can never bloat branding.config. */
export const MAX_COA_REPORTS = 200;
export const MAX_COA_NAME = 200;
export const MAX_COA_TEXT = 120;

/**
 * Coerce untrusted COA config into a closed, safe CoaReport[]. Never throws:
 * non-array input and garbage entries collapse away, name-less rows are dropped
 * (a report with no name is meaningless and the editor requires one), counts
 * and string lengths are capped, and image/link are kept http(s)-only so a
 * javascript:/data: URL can never reach an <img src> or <a href>.
 */
export function normalizeCoaReports(input: unknown): CoaReport[] {
  if (!Array.isArray(input)) return [];
  const out: CoaReport[] = [];
  input.slice(0, MAX_COA_REPORTS).forEach((r, i) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) return;
    const o = r as Record<string, unknown>;
    const name = String(o.name ?? "").trim().slice(0, MAX_COA_NAME);
    if (!name) return; // drop name-less rows
    const id = String(o.id ?? "").trim().slice(0, 60) || `coa-${i}`;
    out.push({
      id,
      name,
      lab: String(o.lab ?? "").slice(0, MAX_COA_TEXT),
      date: String(o.date ?? "").slice(0, MAX_COA_TEXT),
      purity: String(o.purity ?? "").slice(0, MAX_COA_TEXT),
      image: safeHttpUrl(o.image as string | undefined | null),
      link: safeHttpUrl(o.link as string | undefined | null),
    });
  });
  return out;
}

/**
 * Render width for a certificate thumbnail. The COA card crops the scan into a
 * portrait box roughly 340 px wide, so 640 covers a 2x display while keeping a
 * page of dozens of reports off the multi-megabyte path. Tapping a card opens
 * the certificate large in the on-page viewer (see coaCardAction).
 */
export const COA_THUMB_WIDTH = 640;

/** What tapping a COA card does. */
export type CoaCardAction =
  | { kind: "view"; image: string; verifyHref: string }
  | { kind: "link"; href: string }
  | { kind: "none" };

/**
 * A report with a certificate photo opens that photo, large, on the page: the
 * customer reads the certificate without leaving for the lab's website. The
 * lab link, when there is one, stays available as a secondary verify link in
 * the viewer. A link-only report opens the link as before.
 */
export function coaCardAction(report: Pick<CoaReport, "image" | "link">): CoaCardAction {
  const image = (report.image ?? "").trim();
  const link = (report.link ?? "").trim();
  if (image) return { kind: "view", image, verifyHref: link };
  if (link) return { kind: "link", href: link };
  return { kind: "none" };
}

/**
 * The report in the shape the shared ReviewViewer renders: lab as the eyebrow,
 * product name as the title, purity and test date as the caption line.
 */
export function coaViewerReview(report: CoaReport): Review {
  const purity = (report.purity ?? "").trim();
  const date = (report.date ?? "").trim();
  return {
    headline: (report.lab ?? "").trim() || "Lab Report",
    title: (report.name ?? "").trim(),
    subtitle: [purity ? `Purity ${purity}` : "", date ? `Tested ${date}` : ""]
      .filter(Boolean)
      .join(" · "),
    badge: "",
    image: (report.image ?? "").trim(),
  };
}
