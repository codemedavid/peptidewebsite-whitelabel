import type { Protocol } from "@/storefront/types";

/**
 * Per-product protocol details (FEATURES.STORE_PROTOCOL_DETAILS).
 *
 * The extra structured fields live on each Protocol row in branding.config.
 * This module is the single source of truth for:
 *   - normalizing untrusted input (caps, trimming, safe photo URLs)
 *   - stripping the fields when the tenant is NOT granted (fail closed)
 *   - carrying saved details over when an un-entitled editor saves, so a
 *     revoked-then-regranted tenant gets its content back.
 */

export const PROTOCOL_DETAIL_FIELDS = [
  "summary",
  "overview",
  "steps",
  "precautions",
  "storageAfter",
  "photo",
] as const;

export type ProtocolDetailField = (typeof PROTOCOL_DETAIL_FIELDS)[number];

export type ProtocolDetails = {
  summary: string;
  overview: string;
  steps: string[];
  precautions: string[];
  storageAfter: string;
  photo: string;
};

export const PROTOCOL_DETAIL_LIMITS = {
  summary: 200,
  overview: 2000,
  storageAfter: 500,
  listItems: 30,
  listItem: 500,
  photoUrl: 2048,
  // Demo-mode uploads are inlined as data URLs; keep the shared blob bounded.
  photoDataUrl: 1_500_000,
} as const;

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=]+$/i;

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function cleanList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => cleanText(item, PROTOCOL_DETAIL_LIMITS.listItem))
    .filter((item) => item !== "")
    .slice(0, PROTOCOL_DETAIL_LIMITS.listItems);
}

function cleanPhoto(v: unknown): string {
  if (typeof v !== "string") return "";
  const url = v.trim();
  if (/^https?:\/\//i.test(url) && url.length <= PROTOCOL_DETAIL_LIMITS.photoUrl) return url;
  if (DATA_IMAGE_RE.test(url) && url.length <= PROTOCOL_DETAIL_LIMITS.photoDataUrl) return url;
  return "";
}

/** Coerce untrusted input into clean detail fields. Never throws. */
export function normalizeProtocolDetails(input: unknown): ProtocolDetails {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    summary: cleanText(o.summary, PROTOCOL_DETAIL_LIMITS.summary),
    overview: cleanText(o.overview, PROTOCOL_DETAIL_LIMITS.overview),
    steps: cleanList(o.steps),
    precautions: cleanList(o.precautions),
    storageAfter: cleanText(o.storageAfter, PROTOCOL_DETAIL_LIMITS.storageAfter),
    photo: cleanPhoto(o.photo),
  };
}

/** True when the protocol carries any non-empty detail field. */
export function hasProtocolDetails(p: Protocol): boolean {
  const d = normalizeProtocolDetails(p);
  return (
    d.summary !== "" ||
    d.overview !== "" ||
    d.steps.length > 0 ||
    d.precautions.length > 0 ||
    d.storageAfter !== "" ||
    d.photo !== ""
  );
}

function withoutDetails(p: Protocol): Protocol {
  const rest = { ...p };
  for (const field of PROTOCOL_DETAIL_FIELDS) delete rest[field];
  return rest;
}

/** Drop every detail field (new array, input untouched). Non-arrays → []. */
export function stripProtocolDetails(protocols: unknown): Protocol[] {
  if (!Array.isArray(protocols)) return [];
  return (protocols as Protocol[]).map((p) => withoutDetails(p ?? ({} as Protocol)));
}

const nameKey = (name: unknown): string =>
  typeof name === "string" ? name.trim().toLowerCase() : "";

/**
 * For a save by a tenant WITHOUT the grant: ignore any incoming detail fields
 * and re-attach the details already stored on the protocol of the same name,
 * so the owner editing the basic fields never wipes content they paid for.
 */
export function carryOverProtocolDetails(incoming: readonly Protocol[], stored: unknown): Protocol[] {
  const saved = new Map<string, ProtocolDetails>();
  if (Array.isArray(stored)) {
    for (const row of stored as Protocol[]) {
      const key = nameKey(row?.name);
      if (key && !saved.has(key) && hasProtocolDetails(row)) saved.set(key, normalizeProtocolDetails(row));
    }
  }
  return incoming.map((p) => {
    const base = withoutDetails(p);
    const details = saved.get(nameKey(p.name));
    return details ? { ...base, ...details } : base;
  });
}
