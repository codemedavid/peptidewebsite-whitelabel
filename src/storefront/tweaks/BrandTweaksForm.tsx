"use client";

// The full Brand Tweaks form body — every control section ported from the
// design's <TweaksPanel>: AI Hero Designer, section & page toggles, identity,
// colors (hex/RGB/HSL), typography, header/hero/catalog, per-page copy, footer.
//
// It is host-agnostic: it only needs the current `brand` and a `setTweak`
// writer. The storefront mounts it inside a floating, localStorage-backed panel
// (BrandTweaks); the platform admin mounts it inside the Branding editor where
// `setTweak` writes to local state that the "Save branding" button persists to
// the database. `goPage`/`goHome` differ per host (in-app hash vs. open tab).

import { UI_STYLES, UI_STYLE_LABELS, normalizeUiStyle, uiStyleFromLabel } from "@/lib/storefront/ui-style";
import { useState, type ReactNode } from "react";
import type { Brand } from "../types";
import {
  FONT_OPTIONS,
  FONT_WEIGHTS,
  WEIGHT_LABELS,
  LETTER_SPACINGS,
  HERO_FIELD_SIZES,
  type FontWeight,
  type HeroTextField,
  type HeroFieldStyle,
} from "@/lib/theme/tokens";
import {
  ColorField,
  FontStylePicker,
  LogoUpload,
  TweakButton,
  TweakSection,
  TweakSelect,
  TweakText,
  TweakToggle,
  type ImageUploader,
} from "./controls";
import { matchFontPreset } from "@/lib/theme/fontPresets";
import { LOGO_CURVE_PRESETS, logoCurveLabel } from "@/lib/storefront/logo-curve";
import { HERO_VARIANTS } from "@/lib/storefront/hero-style";
import { BoutiqueEditor } from "./BoutiqueEditor";
import { BRAND_BORDER_WIDTH_PRESETS, borderWidthLabel } from "@/lib/storefront/brand-border";
import { withTextColor } from "@/lib/storefront/text-colors";
import { FooterEditor } from "./FooterEditor";
import { DESIGN_FONTS_HREF } from "./designFonts";

const INHERIT = "Inherit";

// Single source of truth for the Transform option labels, shared by the picker
// and the collapsed-card summary so the two never drift. Labels double as a
// preview of the effect (UPPERCASE / lowercase / Capitalize).
const TRANSFORM_LABELS: Record<NonNullable<HeroFieldStyle["transform"]>, string> = {
  uppercase: "UPPERCASE",
  lowercase: "lowercase",
  capitalize: "Capitalize",
  none: "None",
};
const TRANSFORM_TYPES = Object.keys(TRANSFORM_LABELS) as (keyof typeof TRANSFORM_LABELS)[];

// A compact, scannable one-liner of just the attributes a hero copy element
// actually overrides — e.g. "Inter • 48px • Bold • Italic". Returns "" when
// nothing is set, so the card can show a neutral "Theme default" placeholder
// instead of a row of "Inherit"s.
function summarizeFieldStyle(style: HeroFieldStyle): string {
  const parts: string[] = [];
  if (style.font) parts.push(style.font);
  if (style.size) parts.push(`${style.size}px`);
  if (style.weight) parts.push(WEIGHT_LABELS[style.weight]);
  if (style.italic !== undefined) parts.push(style.italic ? "Italic" : "Not italic");
  if (style.transform) parts.push(TRANSFORM_LABELS[style.transform]);
  if (style.letterSpacing !== undefined) {
    const key = Object.keys(LETTER_SPACINGS).find((k) => LETTER_SPACINGS[k] === style.letterSpacing);
    parts.push(key ? `${key} tracking` : `${style.letterSpacing}em`);
  }
  return parts.join(" • ");
}

// The six text-style selectors for one hero copy element. Each control maps the
// stored override (or its undefined "inherit" state) to a friendly option and
// writes a minimal HeroFieldStyle patch back up via onChange.
function HeroFieldControls({
  style,
  onChange,
}: {
  style: HeroFieldStyle;
  onChange: (patch: Partial<HeroFieldStyle>) => void;
}) {
  const weightLabel = (w?: FontWeight) => (w ? WEIGHT_LABELS[w] : INHERIT);
  const spacingLabel = (em?: number) =>
    em === undefined ? INHERIT : (Object.keys(LETTER_SPACINGS).find((k) => LETTER_SPACINGS[k] === em) ?? INHERIT);

  return (
    <>
      <TweakSelect
        label="Font"
        value={style.font ?? INHERIT}
        options={[INHERIT, ...FONT_OPTIONS]}
        onChange={(v) => onChange({ font: v === INHERIT ? undefined : v })}
      />
      <TweakSelect
        label="Size"
        value={style.size ? String(style.size) : INHERIT}
        options={[INHERIT, ...HERO_FIELD_SIZES.map((s) => `${s}px`)]}
        onChange={(v) => onChange({ size: v === INHERIT ? undefined : parseInt(v, 10) })}
      />
      <TweakSelect
        label="Weight"
        value={weightLabel(style.weight)}
        options={[INHERIT, ...FONT_WEIGHTS.map((w) => WEIGHT_LABELS[w])]}
        onChange={(v) =>
          onChange({ weight: v === INHERIT ? undefined : FONT_WEIGHTS.find((w) => WEIGHT_LABELS[w] === v) })
        }
      />
      <TweakSelect
        label="Italic"
        value={style.italic === undefined ? INHERIT : style.italic ? "Italic" : "Not italic"}
        options={[INHERIT, "Italic", "Not italic"]}
        onChange={(v) => onChange({ italic: v === INHERIT ? undefined : v === "Italic" })}
      />
      <TweakSelect
        label="Transform"
        value={style.transform === undefined ? INHERIT : TRANSFORM_LABELS[style.transform]}
        options={[INHERIT, ...TRANSFORM_TYPES.map((t) => TRANSFORM_LABELS[t])]}
        onChange={(v) =>
          onChange({ transform: v === INHERIT ? undefined : TRANSFORM_TYPES.find((t) => TRANSFORM_LABELS[t] === v) })
        }
      />
      <TweakSelect
        label="Letter spacing"
        value={spacingLabel(style.letterSpacing)}
        options={[INHERIT, ...Object.keys(LETTER_SPACINGS)]}
        onChange={(v) => onChange({ letterSpacing: v === INHERIT ? undefined : LETTER_SPACINGS[v] })}
      />
    </>
  );
}

function AccordionChevron() {
  return (
    <svg className="twk-acc-chev" width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3 4.75 6 7.75l3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// One hero copy element rendered as a collapsible card. The header is a single
// click target showing the element name + a compact type summary; expanding it
// reveals the copy text and the full text-style controls. The parent accordion
// owns which card is open, so only one body is mounted at a time.
function HeroCopyCard({
  name,
  summary,
  custom,
  open,
  onToggle,
  bodyId,
  children,
}: {
  name: string;
  summary: string;
  custom: boolean;
  open: boolean;
  onToggle: () => void;
  bodyId: string;
  children: ReactNode;
}) {
  return (
    <div className="twk-acc-item" data-open={open ? "1" : "0"} data-custom={custom ? "1" : "0"}>
      <button
        type="button"
        className="twk-acc-hd"
        aria-expanded={open}
        // Only reference the body while it exists in the DOM (it's lazily
        // mounted when open) so aria-controls never dangles.
        aria-controls={open ? bodyId : undefined}
        onClick={onToggle}
      >
        <span className="twk-acc-dot" aria-hidden="true" />
        <span className="twk-acc-meta">
          <span className="twk-acc-name">{name}</span>
          <span className="twk-acc-sum">{summary || "Theme default"}</span>
        </span>
        <AccordionChevron />
      </button>
      {open && (
        <div className="twk-acc-body" id={bodyId} role="region" aria-label={`${name} text style`}>
          {children}
        </div>
      )}
    </div>
  );
}

// The hero copy elements, in display order. `contentKey` binds the card's copy
// input to its Brand field; `field` binds the type controls to heroFieldStyles.
const HERO_COPY_CARDS: {
  field: HeroTextField;
  name: string;
  contentKey: keyof Brand;
  placeholder?: string;
}[] = [
  { field: "chip", name: "Chip label", contentKey: "heroChipLabel", placeholder: "defaults to brand name" },
  { field: "line1", name: "Line 1", contentKey: "heroLine1" },
  { field: "line2", name: "Line 2 (italic)", contentKey: "heroLine2" },
  { field: "sub", name: "Subhead", contentKey: "heroSub" },
  { field: "cta1", name: "Primary CTA", contentKey: "heroCta1" },
  { field: "cta2", name: "Secondary CTA", contentKey: "heroCta2" },
];

// Accordion of hero copy cards. Replaces the old always-expanded stack of
// per-field controls: every element is visible at a glance as a summary card,
// and only the clicked card expands (single-open) to reveal its full controls.
function HeroCopyAccordion({
  brand,
  setTweak,
  fieldStyle,
  setFieldStyle,
  clearFieldStyle,
}: {
  brand: Brand;
  setTweak: SetTweak;
  fieldStyle: (field: HeroTextField) => HeroFieldStyle;
  setFieldStyle: (field: HeroTextField, patch: Partial<HeroFieldStyle>) => void;
  clearFieldStyle: (field: HeroTextField) => void;
}) {
  const [openField, setOpenField] = useState<HeroTextField | null>(null);

  return (
    <div className="twk-acc">
      {HERO_COPY_CARDS.map(({ field, name, contentKey, placeholder }) => {
        const style = fieldStyle(field);
        const custom = Object.keys(style).length > 0;
        return (
          <HeroCopyCard
            key={field}
            name={name}
            summary={summarizeFieldStyle(style)}
            custom={custom}
            open={openField === field}
            onToggle={() => setOpenField((cur) => (cur === field ? null : field))}
            bodyId={`twk-copy-${field}`}
          >
            <TweakText
              label="Text"
              value={(brand[contentKey] as string | undefined) ?? ""}
              placeholder={placeholder}
              onChange={(v) => setTweak(contentKey, v)}
            />
            <HeroFieldControls style={style} onChange={(patch) => setFieldStyle(field, patch)} />
            <button type="button" className="twk-acc-reset" disabled={!custom} onClick={() => clearFieldStyle(field)}>
              Reset to theme default
            </button>
          </HeroCopyCard>
        );
      })}
    </div>
  );
}

// HERO_VARIANTS is imported from @/lib/storefront/hero-style (single source of
// truth, shared with normalizeHeroVariant) and re-exported for existing callers.
export { HERO_VARIANTS };

// Friendly hero logo size presets (px). "Default" leaves heroLogoSize unset so
// the storefront.css per-variant default applies. Larger sizes fill the hero
// whitespace by enlarging the logo card.
export const HERO_LOGO_SIZES: Record<string, number | undefined> = {
  Default: undefined,
  Medium: 160,
  Large: 200,
  "Extra large": 260,
};
export const HERO_LOGO_SIZE_LABEL = (size?: number): string =>
  Object.entries(HERO_LOGO_SIZES).find(([, v]) => v === size)?.[0] ?? "Default";

// Catalog sort dropdown styles — "Classic" is today's Name / Price low-high /
// Price high-low menu; "Name · Price · Best Sellers" is the simple 3-option
// menu where best sellers rank by real units sold (catalog-sort.ts).
export const SORT_STYLES: Record<string, Brand["catalogSortStyle"]> = {
  Classic: "classic",
  "Name · Price · Best Sellers": "simple",
};
export const SORT_STYLE_LABEL = (style?: Brand["catalogSortStyle"]): string =>
  Object.entries(SORT_STYLES).find(([, v]) => v === style)?.[0] ?? "Classic";

// Local, no-network hero composer — picks a layout + copy from the industry tag.
// (The design called window.claude.complete; this keeps the feature usable offline.)
export function composeHero(industry: string, brandName: string): Partial<Brand> {
  const k = (industry || "").toLowerCase();
  const pick = (...opts: Brand["heroVariant"][]) => opts[Math.floor(Math.random() * opts.length)];
  let variant: Brand["heroVariant"] = "centered";
  if (/saas|tech|app|software|api|platform/.test(k)) variant = pick("split", "card", "spotlight");
  else if (/luxury|design|studio|art|architect/.test(k)) variant = pick("minimal", "editorial");
  else if (/fashion|food|lifestyle|magazine|publish/.test(k)) variant = pick("editorial", "card");
  else if (/performance|auto|gym|sport|crypto/.test(k)) variant = pick("spotlight", "split");
  else if (/beauty|peptide|wellness|skin|health/.test(k)) variant = pick("centered", "card");
  else variant = pick("centered", "split", "card");

  const topic = industry?.trim() || "your brand";
  const chip = topic.toUpperCase().slice(0, 22);
  const lines: [string, string][] = [
    ["Crafted for", topic + "."],
    ["Made to", "stand out."],
    ["The new standard", "in " + topic + "."],
    ["Premium " + topic + ",", "beautifully done."],
  ];
  const [l1, l2] = lines[Math.floor(Math.random() * lines.length)];
  const subs = [
    `A refined experience for ${topic}, with the details that matter and none that don't.`,
    `${brandName || "We"} brings clarity and craft to ${topic}: verified, considered, and built to last.`,
    `Everything you need for ${topic}, presented with intent and shipped with care.`,
  ];
  return {
    heroVariant: variant,
    heroChipLabel: chip,
    heroLine1: l1,
    heroLine2: l2,
    heroSub: subs[Math.floor(Math.random() * subs.length)],
    heroCta1: "Shop Now",
    heroCta2: "Learn More",
  };
}

export type SetTweak = (keyOrEdits: keyof Brand | Partial<Brand>, val?: unknown) => void;

export function BrandTweaksForm({
  brand: t,
  setTweak,
  goPage,
  goHome,
  uploadImage,
}: {
  brand: Brand;
  setTweak: SetTweak;
  goPage: (page: string) => void;
  goHome: () => void;
  /** Optional upload transport for the logo (platform admin passes an operator-auth one). */
  uploadImage?: ImageUploader;
}) {
  const [generating, setGenerating] = useState(false);

  const generateHero = () => {
    setGenerating(true);
    // Brief delay to surface the "Generating…" affordance, then apply.
    setTimeout(() => {
      setTweak(composeHero(t.industry, t.name));
      setGenerating(false);
    }, 450);
  };
  const cycleHeroVariant = () => {
    const i = HERO_VARIANTS.indexOf(t.heroVariant || "centered");
    setTweak("heroVariant", HERO_VARIANTS[(i + 1) % HERO_VARIANTS.length]);
  };

  // Merge a per-field hero text-style patch into heroFieldStyles, pruning any
  // attribute reset to "Inherit" (undefined) so the stored object stays minimal.
  const setFieldStyle = (field: HeroTextField, patch: Partial<HeroFieldStyle>) => {
    const all = t.heroFieldStyles ?? {};
    const next: HeroFieldStyle = { ...(all[field] ?? {}), ...patch };
    (Object.keys(next) as (keyof HeroFieldStyle)[]).forEach((k) => {
      if (next[k] === undefined) delete next[k];
    });
    setTweak("heroFieldStyles", { ...all, [field]: next });
  };
  const fieldStyle = (field: HeroTextField): HeroFieldStyle => t.heroFieldStyles?.[field] ?? {};

  // Drop every override for one field so it falls back to the theme defaults,
  // pruning the key entirely to keep the stored object minimal.
  const clearFieldStyle = (field: HeroTextField) => {
    const all = { ...(t.heroFieldStyles ?? {}) };
    delete all[field];
    setTweak("heroFieldStyles", all);
  };

  return (
    <>
      {/* Load all selectable fonts only while the picker is open. */}
      <link rel="stylesheet" href={DESIGN_FONTS_HREF} />
      <TweakSection label="✨ AI Hero Designer" />
      <TweakText
        label="Industry / what you sell"
        value={t.industry}
        placeholder="e.g. coffee, peptides, SaaS"
        onChange={(v) => setTweak("industry", v)}
      />
      <TweakButton label={generating ? "Generating…" : "Generate hero"} onClick={generateHero} disabled={generating} />
      <TweakButton label="Cycle layout variant" onClick={cycleHeroVariant} />

      <TweakSection label="Sections (show / hide)" />
      <TweakToggle label="Header" value={t.showHeader !== false} onChange={(v) => setTweak("showHeader", v)} />
      <TweakToggle label="Hero" value={t.showHero !== false} onChange={(v) => setTweak("showHero", v)} />
      <TweakToggle label="Categories" value={t.showCategories !== false} onChange={(v) => setTweak("showCategories", v)} />
      <TweakToggle label="Catalog" value={t.showCatalog !== false} onChange={(v) => setTweak("showCatalog", v)} />
      <TweakToggle label="Footer" value={t.showFooter !== false} onChange={(v) => setTweak("showFooter", v)} />

      <TweakSection label="Appearance" />
      {/* Optional editorial frame: a thin border around the whole storefront
          plus a hairline under the hero, tying the header + category-bar
          hairlines into one frame. Default OFF, so existing tenants are
          unaffected until the owner turns it on. Renders via
          .sf-root[data-sf-frame="on"] (storefront.css); the frame color
          follows the theme's border color. */}
      <TweakToggle label="Site border (frame)" value={t.siteBorder === true} onChange={(v) => setTweak("siteBorder", v)} />
      {/* Store-wide surface style. "Glass" frosts the header, cards, cart and
          pop-ups over a soft wash of the store's own colours, so it suits any
          theme. Default classic (glass.css, ui-style.ts). */}
      <TweakSelect
        label="UI style"
        value={UI_STYLE_LABELS[normalizeUiStyle(t.uiStyle)]}
        options={UI_STYLES.map((s) => UI_STYLE_LABELS[s])}
        onChange={(v) => setTweak("uiStyle", uiStyleFromLabel(v))}
      />

      <TweakSection label="Pages (show / hide)" />
      <TweakToggle label="Track Order page" value={t.showPageTrack !== false} onChange={(v) => setTweak("showPageTrack", v)} />
      <TweakToggle label="FAQ page" value={t.showPageFAQ !== false} onChange={(v) => setTweak("showPageFAQ", v)} />
      {/* Hidden when the platform operator hasn't granted the COA / Protocols
          features (admin → Features). Both operator-grantable / default-OFF, so
          an unentitled tenant offers no toggle. Undefined entitlement (platform
          branding editor) is treated as available. */}
      {t.coaEntitled !== false && (
        <TweakToggle label="Lab Reports (COA) page" value={t.showPageCOA !== false} onChange={(v) => setTweak("showPageCOA", v)} />
      )}
      {t.protocolsEntitled !== false && (
        <TweakToggle label="Protocols page" value={t.showPageProtocols !== false} onChange={(v) => setTweak("showPageProtocols", v)} />
      )}
      {/* Hidden when the platform operator hasn't granted the calculator feature
          (admin → Features). Undefined entitlement (e.g. platform branding
          editor) is treated as available. */}
      {t.calculatorEntitled !== false && (
        <TweakToggle label="Calculator page" value={t.showPageCalculator !== false} onChange={(v) => setTweak("showPageCalculator", v)} />
      )}
      {/* Hidden when the platform operator hasn't granted the reviews feature
          (admin → Features). Operator-grantable / default-OFF, so an unentitled
          tenant offers no toggle. Undefined entitlement (platform branding
          editor) is treated as available. */}
      {t.reviewsEntitled !== false && (
        <TweakToggle label="Reviews page" value={t.showPageReviews !== false} onChange={(v) => setTweak("showPageReviews", v)} />
      )}
      <TweakButton label="Open: Home" onClick={goHome} secondary />
      <TweakButton label="Open: Track Order" onClick={() => goPage("track")} secondary />
      <TweakButton label="Open: FAQ" onClick={() => goPage("faq")} secondary />
      <TweakButton label="Open: Lab Reports" onClick={() => goPage("coa")} secondary />
      <TweakButton label="Open: Protocols" onClick={() => goPage("protocols")} secondary />
      <TweakButton label="Open: Reviews" onClick={() => goPage("reviews")} secondary />

      <TweakSection label="Admin Dashboard" />
      <TweakToggle label="Sales Analytics view" value={t.showAdminAnalytics !== false} onChange={(v) => setTweak("showAdminAnalytics", v)} />
      <TweakToggle label="Card Studio view" value={t.showAdminCardStudio !== false} onChange={(v) => setTweak("showAdminCardStudio", v)} />
      <TweakText label="Login title" value={t.adminLoginTitle} onChange={(v) => setTweak("adminLoginTitle", v)} />
      <TweakText label="Login subtitle" value={t.adminLoginSub} placeholder={`defaults to: Enter the admin password for ${t.name || "this tenant"}`} onChange={(v) => setTweak("adminLoginSub", v)} />
      <TweakButton label="Open: Admin Dashboard" onClick={() => goPage("admin")} secondary />

      <TweakSection label="Identity" />
      <TweakText label="Brand name" value={t.name} onChange={(v) => setTweak("name", v)} />
      <LogoUpload value={t.logoUrl} onChange={(v) => setTweak("logoUrl", v)} upload={uploadImage} />
      <TweakText label="Logo URL" value={t.logoUrl} placeholder="or paste a URL" onChange={(v) => setTweak("logoUrl", v)} />
      {/* Corner rounding applied to the logo wherever it renders (header, hero
          logo card, footer). "Square" stores undefined so existing tenants keep
          the pre-feature look. */}
      <TweakSelect
        label="Logo curve"
        value={logoCurveLabel(t.logoCurve)}
        options={Object.keys(LOGO_CURVE_PRESETS)}
        onChange={(v) => setTweak("logoCurve", LOGO_CURVE_PRESETS[v])}
      />

      <TweakSection label="Colors" />
      <ColorField label="Main" value={t.main} onChange={(v) => setTweak("main", v)}
        options={["#B0345E", "#E94B7D", "#0F4C81", "#2A6FDB", "#1F8A5B", "#22B07D", "#7A4FCF", "#9D6BE3", "#C25E1A", "#E08C2A", "#D4AF37", "#1A1A1A", "#5B5B5B", "#FFFFFF"]} />
      <ColorField label="Accent" value={t.accent} onChange={(v) => setTweak("accent", v)}
        options={["#E94B7D", "#F687A8", "#2A6FDB", "#7BB6FF", "#22B07D", "#7DDDB1", "#9D6BE3", "#C9A8F0", "#E08C2A", "#F0B574", "#F23E5C", "#FFC857", "#FF6B35", "#06D6A0"]} />
      <ColorField label="Button" value={t.button} onChange={(v) => setTweak("button", v)}
        options={["#E94B7D", "#B0345E", "#2A6FDB", "#0F4C81", "#22B07D", "#1F8A5B", "#9D6BE3", "#7A4FCF", "#E08C2A", "#C25E1A", "#1A1A1A", "#3A3A3A"]} />
      <ColorField label="Button gradient" value={t.button2} onChange={(v) => setTweak("button2", v)}
        options={["#F687A8", "#FFB3CC", "#7BB6FF", "#A8D0FF", "#7DDDB1", "#A8E6CC", "#C9A8F0", "#E0CCFF", "#F0B574", "#FFD9A8", "#4A4A4A", "#6E6E6E"]} />
      <ColorField label="Background" value={t.background} onChange={(v) => setTweak("background", v)}
        options={["#FFF7FA", "#FFFFFF", "#F5F8FC", "#F4FAF6", "#FAF7FF", "#FAF6F0", "#F8F8F6", "#FFF8EC", "#F0F4F8", "#0F0F12", "#1A1A20", "#0A0E1A"]} />
      <ColorField label="Surface" value={t.surface} onChange={(v) => setTweak("surface", v)}
        options={["#FFFFFF", "#FAFAFA", "#F5F5F5", "#FFF9F5", "#F8FBFF", "#1A1A20", "#252530", "#0F0F12"]} />
      <ColorField label="Text" value={t.text} onChange={(v) => setTweak("text", v)}
        options={["#3B1F2A", "#1A1A1A", "#000000", "#2A2A33", "#3A3A3A", "#5A4A52", "#6B6B6B", "#EFEFEF", "#FFFFFF"]} />

      <TweakSection label="Typography" />
      {/* Global Font Style presets — one click sets heading + body + button
          fonts across every section. Sits above the manual per-role pickers. */}
      <FontStylePicker
        value={matchFontPreset(t.headingFont, t.bodyFont, t.buttonFont)}
        onChange={(p) => setTweak({ headingFont: p.heading, bodyFont: p.body, buttonFont: p.button })}
      />
      <TweakSection label="Individual fonts" />
      <TweakSelect label="Heading font" value={t.headingFont} options={[...FONT_OPTIONS]} onChange={(v) => setTweak("headingFont", v)} />
      <TweakSelect label="Body font" value={t.bodyFont} options={[...FONT_OPTIONS]} onChange={(v) => setTweak("bodyFont", v)} />
      <TweakSelect label="Button font" value={t.buttonFont ?? t.bodyFont} options={[...FONT_OPTIONS]} onChange={(v) => setTweak("buttonFont", v)} />

      <TweakSection label="Header" />
      {/* Optional header color overrides for the sticky site header. Unset =
          inherit (background from Surface, text/icons from Main), so existing
          tenants are unaffected. Mirrors the platform editor's Brand-tab Header
          controls and writes the same headerBg/headerText brand fields. */}
      <ColorField
        label="Header background"
        value={t.headerBg}
        optional
        fallback={t.surface}
        inheritLabel="Inheriting Surface"
        onChange={(v) => setTweak("headerBg", v)}
        onClear={() => setTweak("headerBg", undefined)}
        options={["#FFFFFF", "#FAFAFA", "#F5F5F5", "#FFF9F5", "#F8FBFF", "#1A1A20", "#252530", "#0F0F12"]} />
      <ColorField
        label="Header text"
        value={t.headerText}
        optional
        fallback={t.main}
        inheritLabel="Inheriting Main"
        onChange={(v) => setTweak("headerText", v)}
        onClear={() => setTweak("headerText", undefined)}
        options={["#3B1F2A", "#1A1A1A", "#000000", "#2A2A33", "#3A3A3A", "#5A4A52", "#6B6B6B", "#EFEFEF", "#FFFFFF"]} />
      <TweakToggle label="Logo in header" value={t.headerShowLogo !== false} onChange={(v) => setTweak("headerShowLogo", v)} />
      <TweakToggle label="Brand name in header" value={t.headerShowBrand !== false} onChange={(v) => setTweak("headerShowBrand", v)} />
      <TweakToggle label="Cart" value={t.headerShowCart !== false} onChange={(v) => setTweak("headerShowCart", v)} />
      <TweakToggle label="CTA button" value={t.headerShowCta !== false} onChange={(v) => setTweak("headerShowCta", v)} />

      <TweakSection label="Borders" />
      {/* Optional storefront-wide border overrides: color recolors every
          --brand-border hairline/panel/card frame; width thickens the standard
          1px borders. Unset = theme default at 1px, so existing tenants are
          unaffected. Mirrors the platform editor's Brand-tab Border controls
          and writes the same borderColor/borderWidth brand fields. */}
      <ColorField
        label="Border color"
        value={t.borderColor}
        optional
        fallback="#E5E7EB"
        inheritLabel="Inheriting theme border"
        onChange={(v) => setTweak("borderColor", v)}
        onClear={() => setTweak("borderColor", undefined)}
        options={["#000000", "#1A1A1A", "#3A3A3A", "#6B6B6B", "#D8D7D3", "#E5E7EB", "#F5D9E3", "#C9A961", "#2A6FDB", "#22B07D", "#FFFFFF"]} />
      <TweakSelect
        label="Border width"
        value={borderWidthLabel(t.borderWidth)}
        options={Object.keys(BRAND_BORDER_WIDTH_PRESETS)}
        onChange={(v) => setTweak("borderWidth", BRAND_BORDER_WIDTH_PRESETS[v])}
      />

      <TweakSection label="Hero layout & elements" />
      <TweakSelect label="Layout variant" value={t.heroVariant || "centered"} onChange={(v) => setTweak("heroVariant", v as Brand["heroVariant"])} options={[...HERO_VARIANTS]} />
      <TweakToggle label="Show logo card" value={t.heroShowLogo !== false} onChange={(v) => setTweak("heroShowLogo", v)} />
      <TweakSelect
        label="Logo size"
        value={HERO_LOGO_SIZE_LABEL(t.heroLogoSize)}
        options={Object.keys(HERO_LOGO_SIZES)}
        onChange={(v) => setTweak("heroLogoSize", HERO_LOGO_SIZES[v])}
      />
      <TweakToggle label="Show chip" value={t.heroShowChip !== false} onChange={(v) => setTweak("heroShowChip", v)} />
      <TweakToggle label="Show subhead" value={t.heroShowSub !== false} onChange={(v) => setTweak("heroShowSub", v)} />
      <TweakToggle label="Show CTAs" value={t.heroShowCtas !== false} onChange={(v) => setTweak("heroShowCtas", v)} />
      <TweakToggle label="Show secondary CTA" value={t.heroShowCta2 !== false} onChange={(v) => setTweak("heroShowCta2", v)} />

      <TweakSection label="Hero copy" />
      <HeroCopyAccordion
        brand={t}
        setTweak={setTweak}
        fieldStyle={fieldStyle}
        setFieldStyle={setFieldStyle}
        clearFieldStyle={clearFieldStyle}
      />

      <TweakSection label="Catalog" />
      <TweakText label="Eyebrow" value={t.catalogEyebrow} onChange={(v) => setTweak("catalogEyebrow", v)} />
      <TweakText label="Title" value={t.catalogTitle} onChange={(v) => setTweak("catalogTitle", v)} />
      <TweakToggle label="Show search" value={t.catalogShowSearch !== false} onChange={(v) => setTweak("catalogShowSearch", v)} />
      <TweakToggle label="Show sort" value={t.catalogShowSort !== false} onChange={(v) => setTweak("catalogShowSort", v)} />
      <TweakSelect
        label="Sort menu"
        value={SORT_STYLE_LABEL(t.catalogSortStyle)}
        options={Object.keys(SORT_STYLES)}
        onChange={(v) => setTweak("catalogSortStyle", SORT_STYLES[v])}
      />
      <TweakToggle label="Show product count" value={t.catalogShowCount !== false} onChange={(v) => setTweak("catalogShowCount", v)} />

      <BoutiqueEditor brand={t} setTweak={setTweak} />

      <TweakSection label="Page: Track Order" />
      <TweakText label="Title" value={t.trackTitle} onChange={(v) => setTweak("trackTitle", v)} />
      <TweakText label="Subtitle" value={t.trackSub} onChange={(v) => setTweak("trackSub", v)} />
      <TweakText label="Input placeholder" value={t.trackPlaceholder} onChange={(v) => setTweak("trackPlaceholder", v)} />
      <TweakText label="CTA label" value={t.trackCta} onChange={(v) => setTweak("trackCta", v)} />

      <TweakSection label="Page: FAQ" />
      <TweakText label="Title" value={t.faqTitle} onChange={(v) => setTweak("faqTitle", v)} />

      <TweakSection label="Page: Lab Reports (COA)" />
      <TweakText label="Title" value={t.coaTitle} onChange={(v) => setTweak("coaTitle", v)} />
      <TweakText label="Verified label" value={t.coaVerifiedLabel} onChange={(v) => setTweak("coaVerifiedLabel", v)} />
      <TweakText label="Empty message" value={t.coaEmptyMsg} onChange={(v) => setTweak("coaEmptyMsg", v)} />
      <TweakText label="Info title" value={t.coaInfoTitle} onChange={(v) => setTweak("coaInfoTitle", v)} />
      <TweakText label="Info body" value={t.coaInfoBody} onChange={(v) => setTweak("coaInfoBody", v)} />
      <ColorField
        label="Text color"
        value={t.textColors?.coa}
        optional
        fallback={t.accent}
        inheritLabel="Inheriting Accent"
        onChange={(v) => setTweak("textColors", withTextColor(t.textColors, "coa", v))}
        onClear={() => setTweak("textColors", withTextColor(t.textColors, "coa", undefined))}
        options={["#5E3591", "#3B1F2A", "#1A1A1A", "#2A6FDB", "#1F8A5B", "#C9A961"]} />

      <TweakSection label="Page: Protocols" />
      <TweakText label="Eyebrow" value={t.protocolsEyebrow} onChange={(v) => setTweak("protocolsEyebrow", v)} />
      <TweakText label="Title" value={t.protocolsTitle} onChange={(v) => setTweak("protocolsTitle", v)} />
      <TweakText label="Subtitle" value={t.protocolsSub} onChange={(v) => setTweak("protocolsSub", v)} />

      <TweakSection label="Page: Reviews" />
      <TweakText label="Title" value={t.reviewsTitle} onChange={(v) => setTweak("reviewsTitle", v)} />

      <TweakSection label="Page: Articles" />
      <TweakText label="Title" value={t.articlesTitle} placeholder="Articles (e.g. Tips & Guides)" onChange={(v) => setTweak("articlesTitle", v)} />
      <TweakText label="Intro" value={t.articlesIntro} placeholder="Guides, explainers and notes from our team." onChange={(v) => setTweak("articlesIntro", v)} />

      <TweakSection label="Footer" />
      <TweakToggle label="Show brand block" value={t.footerShowBrand !== false} onChange={(v) => setTweak("footerShowBrand", v)} />
      <TweakToggle label="Show blurb" value={t.footerShowBlurb !== false} onChange={(v) => setTweak("footerShowBlurb", v)} />
      <TweakToggle label="Show socials" value={t.footerShowSocials !== false} onChange={(v) => setTweak("footerShowSocials", v)} />
      <TweakToggle label="Show link columns" value={t.footerShowColumns !== false} onChange={(v) => setTweak("footerShowColumns", v)} />
      <TweakToggle label="Show legal row" value={t.footerShowLegal !== false} onChange={(v) => setTweak("footerShowLegal", v)} />
      <TweakText label="Blurb" value={t.footerBlurb} onChange={(v) => setTweak("footerBlurb", v)} />
      <TweakText label="Copyright" value={t.footerCopyright} placeholder="© {year} {brand}. All rights reserved." onChange={(v) => setTweak("footerCopyright", v)} />
      <TweakText label="Disclaimer" value={t.footerDisclaimer} onChange={(v) => setTweak("footerDisclaimer", v)} />
      <FooterEditor brand={t} setTweak={setTweak} />
    </>
  );
}
