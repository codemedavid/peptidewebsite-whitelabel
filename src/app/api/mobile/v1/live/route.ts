import { mobileCan } from "@/lib/mobile/branding";
import { fail, ok, withMobile } from "@/lib/mobile/http";
import { loadLive } from "@/lib/presence/live.server";
import { lockLiveResponse } from "@/lib/presence/live";
import { getCachedOffer } from "@/lib/features/unlock-offers-server";
import { FEATURES } from "@/lib/features/catalog";


// GET /api/mobile/v1/live — who is on the store right now (website + app).
// Same gate as Insights (mobileCan().analytics): it is visitor analytics.
export async function GET(req: Request) {
  return withMobile(req, { route: "live" }, async (ctx) => {
    const currency = (ctx.tenant.branding?.config as { currency?: unknown } | null | undefined)?.currency;
    if (mobileCan(ctx).liveView) return ok(await loadLive(ctx.tenantId, currency));

    // Sneak peek: only for the OWNER, and only when the unlock rules actually
    // offer Live view to this store (priced, fits, not already covered).
    if (ctx.actor.kind === "owner") {
      const offer = await getCachedOffer(ctx.tenantId, FEATURES.MOBILE_LIVE_VIEW);
      if (offer) return ok(lockLiveResponse(await loadLive(ctx.tenantId, currency), offer));
    }
    return fail("forbidden", "Live visitors aren't available for this account or plan.");
  });
}
