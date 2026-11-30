// Needle size choice at checkout — the pure core.
//
// A store that ships syringes lets the customer pick the needle length they
// prefer (e.g. 8 mm vs 1/2 inch / 13 mm). The picker draws the options TO
// SCALE side by side with mm + inch labels, so nobody has to guess what
// "1/2 inch" looks like. The owner configures the question in the store admin
// (branding.config.needleChoice); the choice rides on the order inside the
// existing `customer` JSON (customer.needle), so there is no db:push.
//
// SERVER-AUTHORITATIVE: the client only sends the option id. At placement
// resolveNeedleForOrder() looks it up in the tenant's own config and stamps
// the owner's label — a tampered client can neither invent an option nor skip
// a required one. Pure; covered by scripts/test-needle-choice.ts.

export const MM_PER_INCH = 25.4;
export const MAX_NEEDLE_OPTIONS = 6;
export const MIN_NEEDLE_MM = 2;
export const MAX_NEEDLE_MM = 40;
export const MAX_NEEDLE_LABEL = 60;
export const MAX_NEEDLE_QUESTION = 80;
export const MAX_NEEDLE_HELP = 300;

export type NeedleOption = {
  id: string;
  /** What the customer and the owner read: "8 mm". */
  label: string;
  /** True length used to draw the comparison to scale. */
  lengthMm: number;
  /** Optional extra, e.g. "31G · most common". */
  note?: string;
};

export type NeedleChoiceConfig = {
  enabled: boolean;
  /** The question above the picker. */
  label: string;
  help: string;
  /** When true the order can't be placed without a pick. */
  required: boolean;
  options: NeedleOption[];
  /** Optional real photo of the needles side by side (owner upload). */
  photoUrl?: string;
};

export const DEFAULT_NEEDLE_OPTIONS: NeedleOption[] = [
  { id: "8mm", label: "8 mm", lengthMm: 8, note: "Shorter · most common" },
  { id: "13mm", label: "1/2 inch (13 mm)", lengthMm: 12.7, note: "Longer" },
];

export const DEFAULT_NEEDLE_CHOICE: NeedleChoiceConfig = {
  enabled: false,
  label: "Choose your needle size",
  help: "Both sizes are shown to scale below so you can compare the actual length.",
  required: true,
  options: DEFAULT_NEEDLE_OPTIONS,
};

const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function normalizeOption(raw: unknown, i: number): NeedleOption | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const mm = Number(o.lengthMm);
  if (!Number.isFinite(mm) || mm < MIN_NEEDLE_MM || mm > MAX_NEEDLE_MM) return null;
  const lengthMm = Math.round(mm * 10) / 10;
  const label = text(o.label, MAX_NEEDLE_LABEL) || `${lengthMm} mm`;
  const id = text(o.id, 30).replace(/[^A-Za-z0-9_-]/g, "") || `n${i + 1}`;
  const note = text(o.note, MAX_NEEDLE_LABEL);
  return { id, label, lengthMm, ...(note ? { note } : {}) };
}

/** Untrusted config → closed config. Never throws; junk falls back to defaults. */
export function normalizeNeedleChoice(input: unknown): NeedleChoiceConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) return DEFAULT_NEEDLE_CHOICE;
  const o = input as Record<string, unknown>;
  const seen = new Set<string>();
  const options = (Array.isArray(o.options) ? o.options : DEFAULT_NEEDLE_OPTIONS)
    .slice(0, MAX_NEEDLE_OPTIONS)
    .map(normalizeOption)
    .filter((opt): opt is NeedleOption => opt !== null)
    .map((opt) => {
      let id = opt.id;
      while (seen.has(id)) id = `${id}x`;
      seen.add(id);
      return id === opt.id ? opt : { ...opt, id };
    });
  const photo = String(o.photoUrl ?? "").trim();
  return {
    // Nothing to choose from = nothing to ask.
    enabled: o.enabled === true && options.length > 0,
    label: text(o.label, MAX_NEEDLE_QUESTION) || DEFAULT_NEEDLE_CHOICE.label,
    help: o.help === undefined ? DEFAULT_NEEDLE_CHOICE.help : String(o.help ?? "").trim().slice(0, MAX_NEEDLE_HELP),
    required: o.required !== false,
    options,
    ...(/^https:\/\//i.test(photo) ? { photoUrl: photo.slice(0, 1000) } : {}),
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

export type NeedleResolution =
  | { ok: true; needle: string | null }
  | { ok: false; error: string };

/**
 * The needle label to stamp on an order, decided by the SERVER from the
 * tenant's config. `entitled` is the operator grant (FEATURES.STORE_NEEDLE_CHOICE).
 * Not entitled / not enabled → no needle, whatever the client sent.
 */
export function resolveNeedleForOrder(
  rawConfig: unknown,
  entitled: boolean,
  pickedId: unknown,
): NeedleResolution {
  const config = normalizeNeedleChoice(rawConfig);
  if (!entitled || !config.enabled) return { ok: true, needle: null };
  const id = typeof pickedId === "string" ? pickedId.trim() : "";
  const option = config.options.find((o) => o.id === id);
  if (option) return { ok: true, needle: option.label };
  if (config.required) return { ok: false, error: "Please choose your needle size before placing the order." };
  return { ok: true, needle: null };
}
