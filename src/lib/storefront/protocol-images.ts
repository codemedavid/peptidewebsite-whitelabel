import type { Protocol } from "@/storefront/types";

/**
 * Hard cap on images stored/rendered per protocol. Keeps the shared
 * `branding.config` JSON blob bounded (protocols live there, not in their own
 * table) — especially in demo mode where images are inlined as data URLs.
 */
export const MAX_PROTOCOL_IMAGES = 12;

const isNonBlank = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "";

/**
 * Canonical list of a protocol's images, resolving the new multi-image field
 * against the legacy single `image` for full backward-compatibility.
 *
 * Rules (single source of truth for both the admin form and the public page):
 *   - If `images` is an array, it is authoritative: blanks are dropped, the
 *     list is capped at MAX_PROTOCOL_IMAGES, and the legacy `image` is ignored
 *     (so clearing the gallery to [] never resurrects an old single image).
 *   - Otherwise fall back to the legacy `image` string when it is non-blank.
 *   - Anything else yields [] — never throws on malformed persisted JSON.
 */
export function resolveProtocolImages(p: Protocol): string[] {
  if (Array.isArray(p.images)) {
    return p.images.filter(isNonBlank).slice(0, MAX_PROTOCOL_IMAGES);
  }
  return isNonBlank(p.image) ? [p.image] : [];
}

/**
 * Whether a protocol is shown as its uploaded image(s) alone, hiding the typed
 * fields. Image mode only takes effect once an image exists: an owner can switch
 * a protocol to photo before uploading the photo, and until then the written
 * fields are all a customer has. Every reader (storefront page, share link,
 * tracker guides, community cards) goes through this one rule.
 */
export function isImageOnlyProtocol(p: Protocol): boolean {
  return (p.mode ?? "details") === "image" && resolveProtocolImages(p).length > 0;
}

/**
 * Render widths for a protocol's images. Guide pages are documents, not
 * photography: a tenant can carry dozens of them on one page, so the gallery
 * asks ImageKit for a thumbnail sized to the grid cell (max ~380px wide at 2x
 * DPR) instead of the full page scan, and only the full-size viewer requests a
 * near-native render. Capped just under the ~1190px a 144dpi A4 page renders at
 * so the viewer never pays for an upscale.
 */
export const PROTOCOL_THUMB_WIDTH = 640;
export const PROTOCOL_VIEWER_WIDTH = 1200;
