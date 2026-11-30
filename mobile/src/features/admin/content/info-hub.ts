/**
 * App-side rules for the "information hub" managers: Reconstitution Videos,
 * Needle size choice, protocol detail fields and review progress posts.
 *
 * Mirrors the website's pure modules (src/lib/storefront/recon-videos.ts,
 * needle-choice.ts, protocol-details.ts, protocol-link.ts). These only shape
 * the forms — every save goes through the website action, which re-normalizes
 * everything, so a drift here can never store bad data.
 */

// ── Reconstitution videos ──────────────────────────────────────────────────

export const MAX_RECON_VIDEOS = 120;
export const MAX_VIDEO_TITLE = 140;
export const MAX_VIDEO_NOTE = 600;
export const MAX_VIDEO_URL = 600;
export const MAX_VIDEO_PRODUCTS = 40;
export const MAX_SAFETY_LINES = 12;
export const MAX_PAGE_TITLE = 80;
export const MAX_PAGE_INTRO = 400;
/**
 * Lower than the website's 200 MB: the phone reads the whole file into memory
 * before sending it, so a bigger one risks the app being killed mid-upload.
 */
export const MAX_APP_VIDEO_BYTES = 100 * 1024 * 1024;

export type ReconVideo = { id: string; title: string; url: string; productIds: string[]; note?: string };
export type ReconPage = { title: string; intro: string; safety: string[] };
export type VideoProvider = "youtube" | "vimeo" | "facebook" | "tiktok" | "drive" | "file" | "link";

export const DEFAULT_RECON_PAGE: ReconPage = {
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

const FILE_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;

function safeUrl(raw: unknown): URL | null {
  const s = String(raw ?? "").trim().slice(0, MAX_VIDEO_URL);
  if (!s) return null;
  // Any scheme other than http(s) is refused; a bare "youtu.be/abc" gets https.
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

/** The link as it will be stored, or null when it isn't a usable http(s) link. */
export function normalizeVideoUrl(raw: string): string | null {
  return safeUrl(raw)?.toString() ?? null;
}

/** Which player the website will use for this link; null = not a usable link. */
export function videoProvider(raw: string): VideoProvider | null {
  const u = safeUrl(raw);
  if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|web\.|music\.)/, "");
  if (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com") return "youtube";
  if (host === "vimeo.com" || host.endsWith(".vimeo.com")) return "vimeo";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "drive.google.com") return "drive";
  if (host === "facebook.com" || host === "fb.watch" || host.endsWith(".facebook.com")) return "facebook";
  if (FILE_EXT.test(u.pathname)) return "file";
  return "link";
}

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

const MAX_SLUG_LENGTH = 80;
const FALLBACK_SLUG = "protocol"; // the website shares protocol-link.ts's fallback

function slug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");
  return s || FALLBACK_SLUG;
}

/** Share-link key per video title, index-aligned (website: videoLinkKeys). */
export function videoLinkKeys(titles: readonly string[]): string[] {
  const used = new Set<string>();
  return titles.map((t) => {
    const base = slug(t);
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
    used.add(key);
    return key;
  });
}

export function videoShareUrl(websiteUrl: string, key: string): string {
  return `${websiteUrl.trim().replace(/\/+$/, "")}/videos/${encodeURIComponent(key)}`;
}

const asText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** brand.reconVideos → rows for the list (lenient; the server already cleaned them). */
export function readReconVideos(raw: unknown): ReconVideo[] {
  if (!Array.isArray(raw)) return [];
  const out: ReconVideo[] = [];
  raw.slice(0, MAX_RECON_VIDEOS).forEach((r, i) => {
    if (!r || typeof r !== "object") return;
    const o = r as Record<string, unknown>;
    const url = asText(o.url, MAX_VIDEO_URL);
    if (!url) return;
    const note = asText(o.note, MAX_VIDEO_NOTE);
    out.push({
      id: asText(o.id, 40) || `v${i + 1}`,
      title: asText(o.title, MAX_VIDEO_TITLE),
      url,
      productIds: Array.isArray(o.productIds) ? o.productIds.filter((p): p is string => typeof p === "string").slice(0, MAX_VIDEO_PRODUCTS) : [],
      ...(note ? { note } : {}),
    });
  });
  return out;
}

export function readReconPage(raw: unknown): ReconPage {
  if (!raw || typeof raw !== "object") return DEFAULT_RECON_PAGE;
  const o = raw as Record<string, unknown>;
  return {
    title: asText(o.title, MAX_PAGE_TITLE) || DEFAULT_RECON_PAGE.title,
    intro: typeof o.intro === "string" ? o.intro.slice(0, MAX_PAGE_INTRO) : DEFAULT_RECON_PAGE.intro,
    safety: Array.isArray(o.safety) ? o.safety.filter((l): l is string => typeof l === "string") : DEFAULT_RECON_PAGE.safety,
  };
}

/** Text area → list: one entry per line, trimmed, blanks dropped. */
export function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

const VIDEO_NAME = /\.(mp4|webm|mov|m4v)$/i;

/** Why a picked video can't be uploaded, or null. */
export function appVideoError(file: { size: number | null | undefined; mimeType: string | null | undefined; name: string | null | undefined }): string | null {
  const isVideo = (file.mimeType ?? "").startsWith("video/") || (!file.mimeType && VIDEO_NAME.test(file.name ?? ""));
  if (!isVideo) return "Please pick a video (MP4 or MOV).";
  if (file.size === 0) return "That video is empty. Please pick another one.";
  if (file.size && file.size > MAX_APP_VIDEO_BYTES) return "That video is over 100 MB. Trim it, or upload it to YouTube and paste the link.";
  return null;
}

// ── Needle size choice ─────────────────────────────────────────────────────

export const MM_PER_INCH = 25.4;
export const MAX_NEEDLE_OPTIONS = 6;
export const MIN_NEEDLE_MM = 2;
export const MAX_NEEDLE_MM = 40;
export const MAX_NEEDLE_LABEL = 60;
export const MAX_NEEDLE_QUESTION = 80;
export const MAX_NEEDLE_HELP = 300;

export type NeedleOption = { id: string; label: string; lengthMm: number; note?: string };
export type NeedleChoice = { enabled: boolean; label: string; help: string; required: boolean; options: NeedleOption[]; photoUrl?: string };

export const DEFAULT_NEEDLE_CHOICE: NeedleChoice = {
  enabled: false,
  label: "Choose your needle size",
  help: "Both sizes are shown to scale below so you can compare the actual length.",
  required: true,
  options: [
    { id: "8mm", label: "8 mm", lengthMm: 8, note: "Shorter · most common" },
    { id: "13mm", label: "1/2 inch (13 mm)", lengthMm: 12.7, note: "Longer" },
  ],
};

/** brand.needleChoice (already normalized server-side) → form state. */
export function readNeedleChoice(raw: unknown): NeedleChoice {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_NEEDLE_CHOICE;
  const o = raw as Record<string, unknown>;
  const options = Array.isArray(o.options)
    ? o.options.flatMap((r, i): NeedleOption[] => {
        if (!r || typeof r !== "object") return [];
        const x = r as Record<string, unknown>;
        const mm = Number(x.lengthMm);
        if (!Number.isFinite(mm)) return [];
        const note = asText(x.note, MAX_NEEDLE_LABEL);
        return [{ id: asText(x.id, 30) || `n${i + 1}`, label: asText(x.label, MAX_NEEDLE_LABEL), lengthMm: mm, ...(note ? { note } : {}) }];
      })
    : DEFAULT_NEEDLE_CHOICE.options;
  const photo = asText(o.photoUrl, 1000);
  return {
    enabled: o.enabled === true,
    label: asText(o.label, MAX_NEEDLE_QUESTION) || DEFAULT_NEEDLE_CHOICE.label,
    help: typeof o.help === "string" ? o.help.slice(0, MAX_NEEDLE_HELP) : DEFAULT_NEEDLE_CHOICE.help,
    required: o.required !== false,
    options,
    ...(/^https:\/\//i.test(photo) ? { photoUrl: photo } : {}),
  };
}

/** 8 mm → "5/16 in": the nearest 1/16 inch, how needle lengths are sold. */
export function mmToInchLabel(mm: number): string {
  const inches = mm / MM_PER_INCH;
  const sixteenths = Math.round(inches * 16);
  if (sixteenths <= 0) return `${inches.toFixed(2)} in`;
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths % 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  const frac = num === 0 ? "" : `${num}/${den}`;
  return `${[whole || "", frac].filter(Boolean).join(" ")} in`;
}

/** Why one size row would be dropped on save, or null. */
export function needleOptionError(o: { label: string; lengthMm: number }): string | null {
  if (!Number.isFinite(o.lengthMm) || o.lengthMm < MIN_NEEDLE_MM || o.lengthMm > MAX_NEEDLE_MM) {
    return `Length must be ${MIN_NEEDLE_MM} to ${MAX_NEEDLE_MM} mm.`;
  }
  if (!o.label.trim()) return "Give this size a name.";
  return null;
}

/** Bar length per size as a fraction of the longest, so the preview is to scale. */
export function needleBarFractions(lengthsMm: readonly number[]): number[] {
  const max = Math.max(0, ...lengthsMm);
  return max > 0 ? lengthsMm.map((mm) => mm / max) : [];
}

// ── Protocol detail fields (FEATURES.STORE_PROTOCOL_DETAILS) ────────────────

export const PROTOCOL_DETAIL_LIMITS = { summary: 200, overview: 2000, storageAfter: 500, listItems: 30, listItem: 500 } as const;

/** Text-area shaped form state for one protocol's detail fields. */
export type DetailsDraft = { summary: string; overview: string; steps: string; precautions: string; storageAfter: string; photo: string };

const listText = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").join("\n") : "");

export function detailsDraft(row: Record<string, unknown>): DetailsDraft {
  return {
    summary: asText(row.summary, PROTOCOL_DETAIL_LIMITS.summary),
    overview: typeof row.overview === "string" ? row.overview : "",
    steps: listText(row.steps),
    precautions: listText(row.precautions),
    storageAfter: typeof row.storageAfter === "string" ? row.storageAfter : "",
    photo: typeof row.photo === "string" ? row.photo : "",
  };
}

/** Form state → the website's protocol detail fields (the server trims and caps again). */
export function detailsPayload(d: DetailsDraft) {
  return {
    summary: d.summary.trim(),
    overview: d.overview.trim(),
    steps: linesOf(d.steps).slice(0, PROTOCOL_DETAIL_LIMITS.listItems),
    precautions: linesOf(d.precautions).slice(0, PROTOCOL_DETAIL_LIMITS.listItems),
    storageAfter: d.storageAfter.trim(),
    photo: d.photo,
  };
}

// ── Review progress posts ──────────────────────────────────────────────────

export const MAX_REVIEW_PROGRESS = 80;
