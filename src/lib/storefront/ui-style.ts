// Storefront UI style: the surface treatment painted over the whole store.
//
// "classic" (default) is today's look: solid cards, solid drawers, flat page.
// "glass" is the frosted look built for vrjonina: an ambient colour wash
// behind the page, translucent cards and chips, and blurred glass on the
// header, sticky bars, cart drawer and pop-ups.
//
// Glass is a STYLE, not a palette. Every colour in glass.css is derived from
// the tenant's own --brand-* tokens with color-mix(), so any theme preset or
// custom palette gets its own tinted glass with no per-tenant CSS.
//
// The value lives in branding.config (untrusted JSON), so normalizeUiStyle
// fails closed to "classic": an unknown value keeps the pre-feature look.

export const UI_STYLES = ["classic", "glass"] as const;
export type UiStyle = (typeof UI_STYLES)[number];

export const UI_STYLE_LABELS: Record<UiStyle, string> = {
  classic: "Classic (solid)",
  glass: "Glass (frosted)",
};

export function normalizeUiStyle(value: unknown): UiStyle {
  return value === "glass" ? "glass" : "classic";
}

/** The `data-sf-ui` attribute for `.sf-root`. Undefined for classic, so a
 *  classic store renders byte-identical markup to before the feature. */
export function uiStyleAttr(value: unknown): "glass" | undefined {
  return normalizeUiStyle(value) === "glass" ? "glass" : undefined;
}

/** Maps a picker label back to its stored value (labels are what the
 *  TweakSelect control shows). Unknown labels fall back to classic. */
export function uiStyleFromLabel(label: string): UiStyle {
  const hit = UI_STYLES.find((s) => UI_STYLE_LABELS[s] === label);
  return hit ?? "classic";
}
