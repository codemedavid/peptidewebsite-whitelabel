import { fail, ok, withSession } from "@/lib/mobile/http";
import { FEATURES } from "@/lib/features/catalog";
import { appStorefrontOrigin } from "@/lib/mobile/storefront-origin";
import { storeDisplayName } from "@/lib/mobile/store-name";
import { myReferralSummary } from "@/lib/storefront/referrals-ledger.server";
import {
  STORE_CREDIT_CODE,
  friendOfferText,
  normalizeReferralProgram,
  referralProgramLive,
  referralShareMessage,
  referralShareUrl,
  rewardOfferText,
} from "@/lib/storefront/referrals";
import type { MyReferralResponse } from "@/lib/mobile/contract";

// GET /api/mobile/v1/referrals: the signed-in CUSTOMER's referral code, share
// text and rewards (the app's "Refer friends" screen; the website's
// equivalent is My Account → Invite friends). 404 unless the store holds
// storefront.referrals. Same server core as the website (referrals.server.ts).
export async function GET(req: Request) {
  return withSession(req, { route: "referrals" }, async (principal) => {
    if (principal.kind !== "customer") return fail("forbidden", "This is for customers.");
    const ctx = principal.ctx;
    if (ctx.customer.guest) return fail("forbidden", "Create an account to get your referral code.");
    if (!ctx.tenant.has(FEATURES.STORE_REFERRALS)) return fail("not_found", "Referrals aren't available for this store.");
    const config = (ctx.tenant.branding?.config ?? {}) as Record<string, unknown>;
    const program = normalizeReferralProgram(config.referralProgram);
    const currency = typeof config.currency === "string" && config.currency ? config.currency : "₱";
    const summary = await myReferralSummary(ctx.tenantId, ctx.customer.id);
    const origin = appStorefrontOrigin(ctx.slug) ?? "";
    const shareUrl = summary.code && origin ? referralShareUrl(origin, summary.code) : "";
    const friend = friendOfferText(program, currency);
    const reward = rewardOfferText(program, currency);
    const body: MyReferralResponse = {
      live: referralProgramLive(program),
      code: summary.code,
      shareUrl,
      shareMessage: shareUrl ? referralShareMessage(storeDisplayName(ctx.tenant), program, currency, shareUrl) : "",
      headline: `Give ${friend}, get ${reward}`,
      explainer: `Friends get ${friend} their first order with your code. You earn ${reward} once their order is ${
        program.rewardOn === "delivered" ? "delivered" : "confirmed"
      }.`,
      currency,
      friendsJoined: summary.friendsJoined,
      rewardsEarned: summary.rewardsEarned,
      pending: summary.pending,
      creditBalance: summary.creditBalance,
      creditCode: STORE_CREDIT_CODE,
      vouchers: summary.vouchers.map((v) => ({ id: v.id, code: v.code ?? "", amount: v.amount })),
    };
    return ok(body);
  });
}
