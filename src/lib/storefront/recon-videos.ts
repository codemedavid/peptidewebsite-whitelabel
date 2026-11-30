// Reconstitution videos — the pure core.
//
// The store owner adds a "how to reconstitute" tutorial by pasting a LINK
// (YouTube, Vimeo, Facebook, TikTok, Google Drive, or a direct .mp4). We never
// host the video: the row in branding.config.reconVideos is ~200 bytes, the
// thumbnail comes from the provider, and the player only loads when tapped.
// That is the whole storage story — no upload, no bandwidth bill, no db:push.
//
// Each video also gets its own share link, built the same way protocols do it
// (lib/storefront/protocol-link.ts):
//
//   /videos/<key>              server route, answers chat crawlers with OG tags
//   #videos/<key>              the same target inside the SPA
//   https://host/videos/<key>  what the owner pastes into Messenger/Viber
//
// Pure (no DB, no React, no `server-only`) so the admin, the page, the SPA
// router and the server route share one definition. Covered by
// scripts/test-recon-videos.ts.

import { protocolLinkKeys, protocolSlug } from "./protocol-link";

export const VIDEO_SEGMENT = "videos";

export const MAX_RECON_VIDEOS = 120;
export const MAX_VIDEO_TITLE = 140;
export const MAX_VIDEO_NOTE = 600;
export const MAX_VIDEO_URL = 600;
export const MAX_VIDEO_PRODUCTS = 40;
export const MAX_SAFETY_LINES = 12;
export const MAX_SAFETY_LINE = 280;
export const MAX_PAGE_TITLE = 80;
export const MAX_PAGE_INTRO = 400;

export type ReconVideo = {
  /** Stable id so edits/reorders never confuse rows. */
  id: string;
  title: string;
  /** The link exactly as the owner pasted it (validated http/https). */
  url: string;
  /** Products this tutorial is for — drives the per-product filter and the
   *  "How to reconstitute" button in the product detail modal. */
  productIds: string[];
  /** Optional short caption under the video (dose, water amount, tips). */
  note?: string;
};

export type ReconVideosPage = {
  title: string;
  intro: string;
  /** Safety reminders shown in a box above the videos. */
  safety: string[];
};

export type VideoProvider = "youtube" | "vimeo" | "facebook" | "tiktok" | "drive" | "file" | "link";

export type VideoEmbed = {
  provider: VideoProvider;
  /** iframe src (or the <video> src for "file"); "" for a plain "link". */
  embedUrl: string;
  /** Provider thumbnail when one is derivable from the URL alone. */
  thumbnail: string | null;
  /** Vertical (9:16) players: Shorts and TikTok. */
  vertical: boolean;
  /** Where "Open in app" goes — always the owner's own link. */
  watchUrl: string;
};

export const DEFAULT_RECON_PAGE: ReconVideosPage = {
  title: "Reconstitution Videos",
  intro: "Step-by-step tutorials on how to mix and prepare your products. Find your product below and watch before your first dose.",
  safety: [
    "Wash your hands and wipe the vial tops with an alcohol swab before every step.",
    "Use bacteriostatic water only, and add it slowly along the side of the vial. Never shake, swirl gently.",
    "Use a new sterile syringe every time. Never share needles.",
    "Store reconstituted vials in the refrigerator (2 to 8°C) and away from light.",
    "This content is for educational purposes. Ask your healthcare provider before starting.",
  ],
};

// ── Uploaded video files ───────────────────────────────────────────────────
//
// Besides pasting a link, the owner can upload a video FILE. The browser sends
// it straight to ImageKit (tenant-folder scoped auth from the server, see
// getReconVideoUploadAuthAction) because a server action body is capped at
// 4.5 MB on Vercel. The stored row is just the resulting .mp4/.mov URL, which
// the "file" provider below already plays in a <video> element.

/** Client-side cap; ImageKit's own plan limit may be lower and is surfaced as-is. */
export const MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024;
const UPLOAD_EXT = /\.(mp4|webm|mov|m4v)$/i;

export type VideoFileInfo = { name: string; type: string; size: number };

/** Why this file can't be uploaded as a video, or null when it can. */
export function videoUploadError(file: VideoFileInfo): string | null {
  const looksVideo = file.type.startsWith("video/") || UPLOAD_EXT.test(file.name);
  if (!looksVideo) return "That file isn't a video. Use an MP4, MOV or WebM file.";
  if (file.size <= 0) return "That video file is empty.";
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    return `That video is too large (max ${Math.round(MAX_VIDEO_UPLOAD_BYTES / 1024 / 1024)} MB). Trim it, or upload it to YouTube and paste the link.`;
  }
  return null;
}

/** A safe, lowercase storage name that always ends in a video extension. */
export function safeVideoFileName(raw: string): string {
  const name = String(raw ?? "").split(/[\\/]/).filter(Boolean).join("-").toLowerCase();
  const ext = name.match(UPLOAD_EXT)?.[1] ?? "mp4";
  const base = name
    .replace(UPLOAD_EXT, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "video"}.${ext}`;
}

/** ImageKit renders a poster frame for any hosted video at <url>/ik-thumbnail.jpg. */
function imageKitVideoThumbnail(u: URL): string | null {
  if (!/(^|\.)imagekit\.io$/i.test(u.hostname)) return null;
  return `${u.origin}${u.pathname}/ik-thumbnail.jpg`;
}

// ── URL parsing ────────────────────────────────────────────────────────────

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const FILE_EXT = /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i;

/** http(s) URL or null. Rejects javascript:, data: and garbage. */
export function safeVideoUrl(raw: unknown): URL | null {
  const s = String(raw ?? "").trim().slice(0, MAX_VIDEO_URL);
  if (!s) return null;
  // A scheme other than http(s) is refused outright (javascript:, data:…);
  // a bare "youtu.be/abc" (no scheme) gets https.
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

function youtubeId(u: URL): { id: string; short: boolean } | null {
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
  if (host === "youtu.be") {
    const id = u.pathname.split("/")[1] ?? "";
    return YT_ID.test(id) ? { id, short: false } : null;
  }
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  const v = u.searchParams.get("v");
  if (v && YT_ID.test(v)) return { id: v, short: false };
  const [, kind, id] = u.pathname.split("/");
  if ((kind === "shorts" || kind === "embed" || kind === "live" || kind === "v") && id && YT_ID.test(id)) {
    return { id, short: kind === "shorts" };
  }
  return null;
}

function vimeoId(u: URL): string | null {
  const host = u.hostname.replace(/^www\./, "");
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;
  return u.pathname.split("/").find((part) => /^\d{5,}$/.test(part)) ?? null;
}

function tiktokId(u: URL): string | null {
  if (!/(^|\.)tiktok\.com$/.test(u.hostname)) return null;
  const m = u.pathname.match(/\/video\/(\d{8,})/);
  return m ? m[1] : null;
}

function driveId(u: URL): string | null {
  if (u.hostname !== "drive.google.com") return null;
  const m = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  const id = u.searchParams.get("id");
  return id && /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
}

function isFacebookVideo(u: URL): boolean {
  const host = u.hostname.replace(/^(www\.|m\.|web\.)/, "");
  return host === "facebook.com" || host === "fb.watch";
}

/**
 * Turn an owner-pasted link into something the page can play. Never throws;
 * an unsafe link returns null (the admin refuses it, the page skips it).
 * Anything http(s) we can't embed still works as a plain "link" card that
 * opens in a new tab, so a new platform never breaks the page.
 */
export function parseVideoUrl(raw: unknown): VideoEmbed | null {
  const u = safeVideoUrl(raw);
  if (!u) return null;
  const watchUrl = u.toString();

  const yt = youtubeId(u);
  if (yt) {
    return {
      provider: "youtube",
      // nocookie domain: no tracking cookies until the viewer presses play.
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt.id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`,
      thumbnail: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`,
      vertical: yt.short,
      watchUrl,
    };
  }
  const vimeo = vimeoId(u);
  if (vimeo) {
    return { provider: "vimeo", embedUrl: `https://player.vimeo.com/video/${vimeo}?autoplay=1&playsinline=1`, thumbnail: null, vertical: false, watchUrl };
  }
  const tiktok = tiktokId(u);
  if (tiktok) {
    return { provider: "tiktok", embedUrl: `https://www.tiktok.com/embed/v2/${tiktok}`, thumbnail: null, vertical: true, watchUrl };
  }
  const drive = driveId(u);
  if (drive) {
    return { provider: "drive", embedUrl: `https://drive.google.com/file/d/${drive}/preview`, thumbnail: null, vertical: false, watchUrl };
  }
  if (isFacebookVideo(u)) {
    return {
      provider: "facebook",
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(watchUrl)}&show_text=false&autoplay=true`,
      thumbnail: null,
      vertical: /\/reel\//.test(u.pathname),
      watchUrl,
    };
  }
  if (FILE_EXT.test(u.pathname)) {
    return { provider: "file", embedUrl: watchUrl, thumbnail: imageKitVideoThumbnail(u), vertical: false, watchUrl };
  }
  return { provider: "link", embedUrl: "", thumbnail: null, vertical: false, watchUrl };
}

/** Friendly provider name for the admin preview and the "Open in …" link. */
export function providerLabel(p: VideoProvider): string {
  const labels: Record<VideoProvider, string> = {
    youtube: "YouTube",
    vimeo: "Vimeo",
    facebook: "Facebook",
    tiktok: "TikTok",
    drive: "Google Drive",
    file: "Video file",
    link: "Website",
  };
  return labels[p];
}

// ── Normalizers (the trust boundary) ───────────────────────────────────────

const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function normalizeIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const id = raw.trim().slice(0, 60);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= MAX_VIDEO_PRODUCTS) break;
  }
  return out;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/**
 * Untrusted list → clean ReconVideo[]. Rows without a safe (http/https) link
 * are dropped; untitled rows get a fallback title so they still list. Ids are
 * kept when present and unique, otherwise assigned.
 */
export function normalizeReconVideos(input: unknown): ReconVideo[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: ReconVideo[] = [];
  input.slice(0, MAX_RECON_VIDEOS).forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return;
    const o = raw as Record<string, unknown>;
    const url = safeVideoUrl(o.url);
    if (!url) return;
    let id = text(o.id, 40).replace(/[^A-Za-z0-9_-]/g, "");
    if (!id || seen.has(id)) id = `v${i + 1}-${Math.abs(hash(url.toString())).toString(36)}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    const note = String(o.note ?? "").trim().slice(0, MAX_VIDEO_NOTE);
    out.push({
      id,
      title: text(o.title, MAX_VIDEO_TITLE) || "Reconstitution video",
      url: url.toString(),
      productIds: normalizeIds(o.productIds),
      ...(note ? { note } : {}),
    });
  });
  return out;
}

/** Untrusted page copy → clean page copy, defaults where never set. */
export function normalizeReconPage(input: unknown): ReconVideosPage {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const safety = Array.isArray(o.safety)
    ? o.safety.map((l) => text(l, MAX_SAFETY_LINE)).filter(Boolean).slice(0, MAX_SAFETY_LINES)
    : DEFAULT_RECON_PAGE.safety;
  return {
    title: text(o.title, MAX_PAGE_TITLE) || DEFAULT_RECON_PAGE.title,
    intro: o.intro === undefined ? DEFAULT_RECON_PAGE.intro : String(o.intro ?? "").trim().slice(0, MAX_PAGE_INTRO),
    safety,
  };
}

/** The videos connected to one product, in the owner's order. */
export function videosForProduct(videos: readonly ReconVideo[], productId: string): ReconVideo[] {
  return videos.filter((v) => v.productIds.includes(productId));
}

// ── Share links ────────────────────────────────────────────────────────────

/** Link key per video, index-aligned and unique, from the TITLE (same rules as protocols). */
export function videoLinkKeys(videos: readonly { title?: string | null }[]): string[] {
  return protocolLinkKeys(videos.map((v) => ({ name: v.title })));
}

export function videoPath(key: string): string {
  return `/${VIDEO_SEGMENT}/${encodeURIComponent(key)}`;
}

export function videoHash(key: string): string {
  return `#${VIDEO_SEGMENT}/${encodeURIComponent(key)}`;
}

export function videoShareUrl(origin: string | null | undefined, key: string): string {
  const base = (origin ?? "").trim().replace(/\/+$/, "");
  return base ? `${base}${videoPath(key)}` : videoPath(key);
}

/** Key out of "#videos/<key>", or null (a bare "#videos" is the page itself). */
export function parseVideoHash(hash: string | null | undefined): string | null {
  const [segment, key = ""] = (hash ?? "").replace(/^#/, "").split("/");
  if (segment !== VIDEO_SEGMENT || !key) return null;
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

/** Index of the video a link key names, or -1 (renamed/removed → whole page). */
export function findVideoIndexByLinkKey(
  videos: readonly { title?: string | null }[],
  key: string | null | undefined,
): number {
  const wanted = (key ?? "").trim();
  if (!wanted) return -1;
  const keys = videoLinkKeys(videos);
  const exact = keys.indexOf(wanted);
  return exact >= 0 ? exact : keys.indexOf(protocolSlug(wanted));
}
