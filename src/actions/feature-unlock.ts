"use server";

// Store-owner side of feature unlocks. The owner sees locked features that fit
// their store (lib/features/unlock-offers), pays one of the platform's
// receiving accounts, then tells us on WhatsApp (prefilled message) and/or
// uploads proof here. That files a PENDING UpgradeRequest with
// toPlan = "feature:<key>"; the operator approves it in Super Admin → Upgrades
// (actions/admin-upgrades.ts), which grants the feature. Nothing here grants.

import { prisma } from "@/lib/db/prisma";
import { isDemoMode } from "@/lib/demo/fixtures";
import { requireStoreOwner } from "@/lib/auth/staff-guard";
import { getTenantSlug } from "@/lib/tenant/headers";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { getPackagePayment } from "@/lib/platform/package-payment-server";
import { visiblePackagePaymentMethods, type PackagePaymentMethod } from "@/lib/platform/package-payment";
import { getUnlockOffers } from "@/lib/features/unlock-offers-server";
import { featureUnlockTarget, unlockWhatsappMessage, unlockWhatsappUrl } from "@/lib/features/unlock-pricing";
import { formatPesos } from "@/lib/admin/plans";
import type { UnlockOffer } from "@/lib/features/unlock-offers";
import { SITE } from "@/marketing/config";

export type UnlockContext = {
  offers: UnlockOffer[];
  methods: PackagePaymentMethod[];
  businessName: string;
  whatsappDisplay: string;
};

const MAX_OFFERS = 30;

export async function getUnlockContextAction(limit?: number): Promise<UnlockContext | { error: string }> {
  const tenantId = await requireStoreOwner();
  if (!tenantId) return { error: "Only the store owner can unlock features." };
  const cap = Math.min(Math.max(Number(limit) || MAX_OFFERS, 1), MAX_OFFERS);
  try {
    const [offers, payment, tenant] = await Promise.all([
      getUnlockOffers(tenantId, cap),
      getPackagePayment(),
      isDemoMode()
        ? Promise.resolve(null)
        : prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    ]);
    return {
      offers,
      methods: visiblePackagePaymentMethods(payment),
      businessName: tenant?.name ?? "",
      whatsappDisplay: SITE.contactWhatsappDisplay,
    };
  } catch (err) {
    console.error("[unlocks] context failed", { tenantId, err });
    return { error: "Couldn't load features right now. Please try again." };
  }
}

/** After "I've paid": the prefilled WhatsApp hand-off (built here so web + app send the same text). */
export type UnlockSubmitted = {
  ok: true;
  whatsappMessage: string;
  whatsappUrl: string;
  whatsappDisplay: string;
};

const MAX_URL = 600;
/** Pay method recorded when no receiving accounts are set up (details arranged on WhatsApp). */
const WHATSAPP_ARRANGED = "Arranged on WhatsApp";
const MAX_METHOD = 80;

/**
 * File the unlock. The key and price are re-derived on the server from the
 * live offer list, so a client can't buy a feature it isn't offered or name
 * its own price. Proof is optional — many owners send it on WhatsApp instead.
 */
export async function submitFeatureUnlockAction(input: {
  key: string;
  payMethod: string;
  proofUrl?: string;
}): Promise<UnlockSubmitted | { error: string }> {
  const tenantId = await requireStoreOwner();
  if (!tenantId) return { error: "Only the store owner can unlock features." };
  if (isDemoMode()) return { error: "Unlocks aren't available in the demo store." };

  const noMethods = visiblePackagePaymentMethods(await getPackagePayment()).length === 0;
  const payMethod = String(input?.payMethod ?? "").trim().slice(0, MAX_METHOD) || (noMethods ? WHATSAPP_ARRANGED : "");
  const proofUrl = String(input?.proofUrl ?? "").trim().slice(0, MAX_URL);
  if (!payMethod) return { error: "Pick the payment method you used." };
  if (proofUrl && !/^https:\/\//.test(proofUrl)) return { error: "That proof upload didn't work. Please upload it again." };

  let businessName = "";
  const offers = await getUnlockOffers(tenantId, MAX_OFFERS);
  const offer = offers.find((o) => o.key === input?.key);
  if (!offer) return { error: "This feature isn't available to unlock for your store." };
  if (offer.pending) return { error: "We already have your payment for this feature. We'll switch it on shortly." };

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, plan: { select: { key: true } } },
    });
    if (!tenant) return { error: "Store not found." };
    businessName = tenant.name;
    await prisma.upgradeRequest.create({
      data: {
        tenantId,
        fromPlan: tenant.plan.key,
        toPlan: featureUnlockTarget(offer.key),
        amountCents: offer.priceCents,
        creditCents: 0,
        payMethod,
        proofUrl: proofUrl || null,
      },
    });
  } catch (err) {
    console.error("[unlocks] submit failed", { tenantId, err });
    return { error: "Couldn't send your request right now. Please message us on WhatsApp." };
  }

  revalidateTenant(tenantId, await getTenantSlug());
  const message = { businessName, featureLabel: offer.label, priceLabel: formatPesos(offer.priceCents), payMethod };
  return {
    ok: true,
    whatsappMessage: unlockWhatsappMessage(message),
    whatsappUrl: unlockWhatsappUrl(message),
    whatsappDisplay: SITE.contactWhatsappDisplay,
  };
}
