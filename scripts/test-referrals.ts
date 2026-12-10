/**
 * Self-contained test for the customer referral rules
 * (src/lib/storefront/referrals.ts). No DB, no Next.
 *
 *   npm run test:referrals
 */

import assert from "node:assert";

import {
  DEFAULT_REFERRAL_PROGRAM,
  STORE_CREDIT_CODE,
  contactPhone,
  creditBalance,
  friendOfferText,
  isReferralCodeShape,
  isStoreCreditCode,
  isVoucherCode,
  mintReferralCode,
  mintVoucherCode,
  normalizeReferralProgram,
  parseRefParam,
  referralFriendPromo,
  referralProgramLive,
  referralProgramProblem,
  referralRewardDue,
  referralShareMessage,
  referralShareUrl,
  referralVoided,
  contactAddress,
  referralNudgeText,
  rewardOfferText,
  sameContact,
  storeCreditPromo,
  voucherPromo,
} from "../src/lib/storefront/referrals";
import { promoCodeError, promoDiscountAmount } from "../src/lib/storefront/promo";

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
const seq = (...vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

console.log("referral program config");

check("absent config → defaults, switched off", () => {
  assert.deepEqual(normalizeReferralProgram(undefined), DEFAULT_REFERRAL_PROGRAM);
  assert.equal(referralProgramLive(normalizeReferralProgram(null)), false);
});

check("junk values are coerced, percent capped at 100, amounts rounded", () => {
  const p = normalizeReferralProgram({
    enabled: "yes",
    friendType: "percent",
    friendValue: 250,
    rewardKind: "credit",
    rewardAmount: "150.6",
    friendMinPurchase: -5,
    rewardOn: "delivered",
  });
  assert.equal(p.enabled, false, "only a real true switches it on");
  assert.equal(p.friendValue, 100);
  assert.equal(p.rewardKind, "credit");
  assert.equal(p.rewardAmount, 151);
  assert.equal(p.friendMinPurchase, 0);
  assert.equal(p.rewardOn, "delivered");
});

check("a program with a zero reward can't go live", () => {
  const p = normalizeReferralProgram({ enabled: true, friendValue: 100, rewardAmount: 0 });
  assert.ok(referralProgramProblem(p));
  assert.equal(referralProgramLive(p), false);
  assert.equal(referralProgramLive({ ...p, rewardAmount: 50 }), true);
});

console.log("codes");

check("referral code = first-name letters + 4 random, unambiguous alphabet", () => {
  const code = mintReferralCode("María Clara Santos", seq(0, 0.5, 0.99, 0.2));
  assert.match(code, /^MARIA[A-Z2-9]{4}$/);
  assert.ok(!/[01OIL]/.test(code.slice(5)));
  assert.ok(isReferralCodeShape(code));
});

check("a name with no usable letters falls back to FRIEND", () => {
  assert.match(mintReferralCode("李", seq(0.1)), /^FRIEND[A-Z2-9]{4}$/);
  assert.match(mintReferralCode("", seq(0.1)), /^FRIEND/);
});

check("voucher codes look like RW-XXXXXX and are told apart from referral codes", () => {
  const v = mintVoucherCode(seq(0.3));
  assert.ok(isVoucherCode(v));
  assert.ok(!isVoucherCode("MARIA7K2P"));
  assert.ok(isStoreCreditCode(" store-credit "));
  assert.ok(!isReferralCodeShape(STORE_CREDIT_CODE), "STORE-CREDIT is never looked up as a referral code");
});

check("?ref= is read, upper-cased, and junk is ignored", () => {
  assert.equal(parseRefParam("?ref=maria7k2p"), "MARIA7K2P");
  assert.equal(parseRefParam("?ref=<script>"), null);
  assert.equal(parseRefParam("?utm=x"), null);
});

check("share link + message", () => {
  const url = referralShareUrl("https://shop.pepweb.store/", "MARIA7K2P");
  assert.equal(url, "https://shop.pepweb.store/?ref=MARIA7K2P");
  const p = normalizeReferralProgram({ enabled: true, friendValue: 150, friendMinPurchase: 1000 });
  const msg = referralShareMessage("Glow Lab", p, "₱", url);
  assert.ok(msg.includes("₱150 off") && msg.includes("₱1,000") && msg.includes(url));
  assert.ok(!/[—–]| - /.test(msg), "no dashes in customer copy");
});

console.log("discount math (shared with promo codes)");

check("friend discount: fixed and percent, min purchase enforced", () => {
  const fixed = referralFriendPromo(normalizeReferralProgram({ friendValue: 200, friendMinPurchase: 1000 }), "MARIA7K2P");
  assert.ok(promoCodeError(fixed, 900));
  assert.equal(promoCodeError(fixed, 1500), null);
  assert.equal(promoDiscountAmount(fixed, 1500), 200);
  const pct = referralFriendPromo(normalizeReferralProgram({ friendType: "percent", friendValue: 10 }), "X1234");
  assert.equal(promoDiscountAmount(pct, 2345), 235);
});

check("store credit never discounts more than the cart", () => {
  const credit = storeCreditPromo(5000);
  assert.equal(promoDiscountAmount(credit, 1200), 1200);
  assert.equal(promoDiscountAmount(storeCreditPromo(300), 1200), 300);
});

check("voucher honours its minimum order", () => {
  const v = voucherPromo("RW-ABCDEF", 100, 500);
  assert.ok(promoCodeError(v, 499));
  assert.equal(promoDiscountAmount(v, 800), 100);
});

check("offer texts", () => {
  const p = normalizeReferralProgram({ rewardKind: "credit", rewardAmount: 250 });
  assert.equal(friendOfferText(p, "₱"), "₱100 off");
  assert.equal(rewardOfferText(p, "₱"), "₱250 store credit");
  assert.equal(rewardOfferText({ ...p, rewardKind: "voucher" }, "₱"), "a ₱250 voucher");
});

check("header note reads as one offer when both sides get the same amount", () => {
  const base = normalizeReferralProgram({ enabled: true, friendType: "fixed", friendValue: 100, rewardAmount: 100 });
  assert.equal(referralNudgeText(base, "₱"), "Earn ₱100 for you and a friend");
  assert.equal(referralNudgeText({ ...base, rewardAmount: 150 }, "₱"), "Invite a friend, earn ₱150");
  assert.equal(referralNudgeText({ ...base, friendType: "percent", friendValue: 10 }, "₱"), "Invite a friend, earn ₱100");
});

console.log("settlement");

check("confirmed trigger rewards at confirmed and every later status", () => {
  for (const s of ["confirmed", "processing", "shipped", "delivered"]) assert.ok(referralRewardDue(s, "confirmed"), s);
  assert.equal(referralRewardDue("new", "confirmed"), false);
  assert.equal(referralRewardDue("cancelled", "confirmed"), false);
});

check("delivered trigger waits for delivery", () => {
  assert.equal(referralRewardDue("shipped", "delivered"), false);
  assert.ok(referralRewardDue("delivered", "delivered"));
});

check("cancelled or purged orders void the referral; a trashed one waits", () => {
  assert.ok(referralVoided("cancelled", false));
  // Deleted for good (purged) voids; the order row is gone.
  assert.ok(referralVoided(null, true));
  assert.equal(referralVoided("confirmed", false), false);
});

console.log("contacts + credit");

check("addresses match despite spacing and punctuation, short ones never match", () => {
  assert.equal(contactAddress("Blk 5 Lot 12, Mabini St."), contactAddress("blk5 lot12 mabini st"));
  assert.equal(contactAddress("Unit 3"), "");
});

check("minted codes use the unambiguous alphabet", () => {
  for (let i = 0; i < 50; i++) {
    assert.match(mintVoucherCode(), /^RW-[A-HJ-NP-Z2-9]{6}$/);
    assert.match(mintReferralCode("Maria Cruz"), /^MARIA[A-HJ-NP-Z2-9]{4}$/);
  }
});

check("phones match on the last 10 digits", () => {
  assert.equal(contactPhone("+63 917 123 4567"), contactPhone("09171234567"));
  assert.equal(contactPhone("123"), "");
});

check("self-referral is caught by email or phone", () => {
  assert.ok(sameContact({ email: "A@x.com " }, { email: "a@x.com" }));
  assert.ok(sameContact({ phone: "0917 123 4567" }, { phone: "+639171234567" }));
  assert.equal(sameContact({ email: "", phone: "" }, { email: "", phone: "" }), false);
});

check("credit balance sums live credit lines only, never below zero", () => {
  const lines = [
    { kind: "credit", amount: 200, voidedAt: null },
    { kind: "credit", amount: -150, voidedAt: null },
    { kind: "credit", amount: -50, voidedAt: new Date() }, // a cancelled order's spend, given back
    { kind: "voucher", amount: 999, voidedAt: null },
  ];
  assert.equal(creditBalance(lines), 50);
  assert.equal(creditBalance([{ kind: "credit", amount: -10, voidedAt: null }]), 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
