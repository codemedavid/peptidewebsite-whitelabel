/**
 * Glass UI style gate (src/lib/storefront/ui-style.ts + src/storefront/glass.css).
 * No DB, no Next.
 *
 *   npm run test:ui-style
 *
 * Guards the two promises of the feature:
 *   1. fail-closed: anything but "glass" is classic, and classic adds no markup
 *   2. reusable on any theme: glass.css takes every colour from --brand-* tokens
 *      (no literal palette colours beyond neutral white/black light & shade),
 *      and every rule is scoped under .sf-root[data-sf-ui="glass"]
 */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  UI_STYLES,
  UI_STYLE_LABELS,
  normalizeUiStyle,
  uiStyleAttr,
  uiStyleFromLabel,
} from "../src/lib/storefront/ui-style";

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e instanceof Error ? e.message : e}`);
  }
}

const root = join(__dirname, "..");
const css = readFileSync(join(root, "src/storefront/glass.css"), "utf8");
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

console.log("normalize");
check("glass stays glass", () => assert.equal(normalizeUiStyle("glass"), "glass"));
check("classic stays classic", () => assert.equal(normalizeUiStyle("classic"), "classic"));
for (const junk of [undefined, null, "", "Glass", "frosted", 1, {}, ["glass"]]) {
  check(`junk ${JSON.stringify(junk)} → classic`, () => assert.equal(normalizeUiStyle(junk), "classic"));
}

console.log("attribute");
check("glass → data-sf-ui=glass", () => assert.equal(uiStyleAttr("glass"), "glass"));
check("classic → no attribute (markup unchanged)", () => assert.equal(uiStyleAttr("classic"), undefined));
check("unset → no attribute", () => assert.equal(uiStyleAttr(undefined), undefined));

console.log("picker labels");
for (const s of UI_STYLES) {
  check(`label round-trips for ${s}`, () => assert.equal(uiStyleFromLabel(UI_STYLE_LABELS[s]), s));
}
check("unknown label → classic", () => assert.equal(uiStyleFromLabel("Neon"), "classic"));

console.log("glass.css is theme-derived and scoped");
check("every selector is scoped to .sf-root[data-sf-ui=\"glass\"]", () => {
  const ruleHeads = [...cssNoComments.matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim()).filter((h) => !h.startsWith("@"));
  for (const head of ruleHeads) {
    for (const sel of head.split(",")) {
      assert.ok(sel.trim().startsWith('.sf-root[data-sf-ui="glass"]'), `unscoped selector: ${sel.trim()}`);
    }
  }
  assert.ok(ruleHeads.length > 10, "glass.css parsed no rules");
});
check("no hard-coded palette colours (only neutral #0b0b0d footer smoke)", () => {
  const hexes = [...cssNoComments.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
  assert.deepEqual([...new Set(hexes)], ["#0b0b0d"]);
});
check("surfaces are mixed from --brand-* tokens", () => {
  for (const token of ["--brand-surface", "--brand-main", "--brand-accent", "--brand-background", "--brand-button"]) {
    assert.ok(cssNoComments.includes(`var(${token}`), `glass.css never uses ${token}`);
  }
});
check("honours reduced transparency", () => assert.ok(css.includes("prefers-reduced-transparency: reduce")));
check("has a no-backdrop-filter fallback", () => assert.ok(css.includes("@supports not")));
check("glass.css is loaded by the storefront layout", () => {
  const layout = readFileSync(join(root, "src/app/(tenant)/(storefront)/layout.tsx"), "utf8");
  assert.ok(layout.includes('import "@/storefront/glass.css"'));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
