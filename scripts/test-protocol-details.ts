/**
 * Gate for per-product protocol details (FEATURES.STORE_PROTOCOL_DETAILS).
 *
 * Runs the REAL pure core (no DB, no React): src/lib/storefront/protocol-details.ts
 *   - normalizer caps + coerces untrusted input
 *   - strip removes every detail field (fail closed when not granted)
 *   - carry-over keeps saved details when an un-entitled editor saves
 * plus source checks that the feature is registered, operator-grantable,
 * outside every plan ceiling, and wired into the brand + share-link + save paths.
 *
 *   npm run test:protocol-details
 */

import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  PROTOCOL_DETAIL_FIELDS,
  PROTOCOL_DETAIL_LIMITS,
  carryOverProtocolDetails,
  hasProtocolDetails,
  normalizeProtocolDetails,
  stripProtocolDetails,
} from "../src/lib/storefront/protocol-details";
import { FEATURES, OPERATOR_GRANTABLE, PLAN_FEATURES, FEATURE_META } from "../src/lib/features/catalog";
import type { Protocol } from "../src/storefront/types";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const base: Protocol = {
  category: "Weight",
  name: "Tirzepatide",
  dosage: "2.5 mg",
  frequency: "Weekly",
  duration: "4 weeks",
  notes: ["Rotate sites"],
  storage: "Fridge",
  images: [],
  image: "",
  mode: "details",
};

const full: Protocol = {
  ...base,
  summary: "Once-weekly GLP-1/GIP",
  overview: "What it is and what it is for.",
  steps: ["Clean the vial", "Draw the dose"],
  precautions: ["Not for pregnant women"],
  storageAfter: "Use within 28 days",
  photo: "https://ik.imagekit.io/x/p.jpg",
};

console.log("protocol-details");

test("normalizer keeps clean values and trims", () => {
  const d = normalizeProtocolDetails({
    summary: "  hi  ",
    overview: "info",
    steps: [" a ", "", null, "b"],
    precautions: ["x"],
    storageAfter: "cold",
    photo: "https://ik.imagekit.io/x.jpg",
  });
  assert.deepStrictEqual(d, {
    summary: "hi",
    overview: "info",
    steps: ["a", "b"],
    precautions: ["x"],
    storageAfter: "cold",
    photo: "https://ik.imagekit.io/x.jpg",
  });
});

test("normalizer caps lengths and list sizes", () => {
  const long = "z".repeat(10_000);
  const d = normalizeProtocolDetails({
    summary: long,
    overview: long,
    steps: Array.from({ length: 200 }, () => long),
    precautions: Array.from({ length: 200 }, () => "p"),
    storageAfter: long,
  });
  assert.strictEqual(d.summary.length, PROTOCOL_DETAIL_LIMITS.summary);
  assert.strictEqual(d.overview.length, PROTOCOL_DETAIL_LIMITS.overview);
  assert.strictEqual(d.steps.length, PROTOCOL_DETAIL_LIMITS.listItems);
  assert.strictEqual(d.steps[0].length, PROTOCOL_DETAIL_LIMITS.listItem);
  assert.strictEqual(d.precautions.length, PROTOCOL_DETAIL_LIMITS.listItems);
  assert.strictEqual(d.storageAfter.length, PROTOCOL_DETAIL_LIMITS.storageAfter);
});

test("normalizer never throws on junk and rejects non-http photos", () => {
  const d = normalizeProtocolDetails({ steps: "nope", precautions: 5, photo: "javascript:alert(1)" });
  assert.deepStrictEqual(d.steps, []);
  assert.deepStrictEqual(d.precautions, []);
  assert.strictEqual(d.photo, "");
  assert.doesNotThrow(() => normalizeProtocolDetails(null));
  assert.doesNotThrow(() => normalizeProtocolDetails("x"));
});

test("data: photos allowed only for images (demo mode uploads)", () => {
  assert.strictEqual(normalizeProtocolDetails({ photo: "data:image/png;base64,AAAA" }).photo, "data:image/png;base64,AAAA");
  assert.strictEqual(normalizeProtocolDetails({ photo: "data:text/html,<b>" }).photo, "");
});

test("hasProtocolDetails reflects any filled field", () => {
  assert.strictEqual(hasProtocolDetails(base), false);
  assert.strictEqual(hasProtocolDetails(full), true);
  assert.strictEqual(hasProtocolDetails({ ...base, steps: [""] }), false);
});

test("strip removes every detail field and never mutates input", () => {
  const input = [full];
  const out = stripProtocolDetails(input);
  for (const f of PROTOCOL_DETAIL_FIELDS) assert.ok(!(f in out[0]), `${f} should be stripped`);
  assert.strictEqual(out[0].name, "Tirzepatide");
  assert.strictEqual(input[0].summary, "Once-weekly GLP-1/GIP", "input untouched");
});

test("strip tolerates non-array input", () => {
  assert.deepStrictEqual(stripProtocolDetails(undefined), []);
  assert.deepStrictEqual(stripProtocolDetails({} as unknown), []);
});

test("carry-over restores saved details by name (case-insensitive) and ignores incoming ones", () => {
  const incoming: Protocol[] = [
    { ...base, name: "tirzepatide ", summary: "SMUGGLED" },
    { ...base, name: "New one" },
  ];
  const out = carryOverProtocolDetails(incoming, [full]);
  assert.strictEqual(out[0].summary, "Once-weekly GLP-1/GIP");
  assert.deepStrictEqual(out[0].steps, ["Clean the vial", "Draw the dose"]);
  assert.ok(!("summary" in out[1]), "no stored row → no details");
  assert.strictEqual(incoming[0].summary, "SMUGGLED", "input untouched");
});

test("carry-over tolerates junk stored config", () => {
  const out = carryOverProtocolDetails([{ ...base }], "junk" as unknown);
  assert.ok(!("summary" in out[0]));
});

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

test("feature is registered, operator-grantable, outside every plan ceiling", () => {
  assert.strictEqual(FEATURES.STORE_PROTOCOL_DETAILS, "storefront.protocol_details");
  assert.ok(OPERATOR_GRANTABLE.has(FEATURES.STORE_PROTOCOL_DETAILS));
  for (const [plan, keys] of Object.entries(PLAN_FEATURES)) {
    assert.ok(!keys.includes(FEATURES.STORE_PROTOCOL_DETAILS), `must not ship in ${plan}`);
  }
  assert.ok(FEATURE_META[FEATURES.STORE_PROTOCOL_DETAILS].label);
});

test("brand projection strips details without the grant", () => {
  const src = read("src/lib/storefront/storefront-brand.ts");
  assert.ok(src.includes("FEATURES.STORE_PROTOCOL_DETAILS"));
  assert.ok(src.includes("stripProtocolDetails"));
});

test("share-link page strips details without the grant", () => {
  const src = read("src/app/(tenant)/(storefront)/protocols/[slug]/page.tsx");
  assert.ok(src.includes("FEATURES.STORE_PROTOCOL_DETAILS"));
  assert.ok(src.includes("stripProtocolDetails"));
});

test("save action re-checks the grant server-side", () => {
  const src = read("src/actions/storefront-admin.ts");
  assert.ok(src.includes("FEATURES.STORE_PROTOCOL_DETAILS"));
  assert.ok(src.includes("carryOverProtocolDetails"));
});

console.log(`\n${passed} passed`);
