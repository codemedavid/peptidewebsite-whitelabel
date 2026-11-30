"use server";

// Platform-operator side of the trial→Business upgrade (Super Admin →
// Upgrades). Approving a pending request is what actually flips the tenant to
// the Business plan and reactivates the storefront (status "active") — the
// store-owner submission (actions/upgrade.ts) never mutates the plan itself.
// Transitions follow lib/trial/upgrade-request.ts: only pending requests can
// be decided, and decisions are final.

import { revalidatePath, revalidateTag } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { requirePlatformUser } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/demo/fixtures";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import {
  canTransitionUpgrade,
  normalizeUpgradeStatus,
  type UpgradeRequestStatus,
} from "@/lib/trial/upgrade-request";
import { Prisma } from "@prisma/client";
import { saveDemoPlatformSetting } from "@/lib/demo/fixtures";
import { platformSettingTag } from "@/lib/platform/platform-setting-cache";
import { planFeatureSet } from "@/lib/features/catalog";
import { applyFeatureWrites } from "@/lib/tenant/feature-write";
import {
  UNLOCK_PRICES_KEY,
  normalizeUnlockSettings,
  parseUnlockTarget,
  type UnlockSettings,
} from "@/lib/features/unlock-pricing";
import { getUnlockSettings, UNLOCK_SETTINGS_TAG } from "@/lib/features/unlock-offers-server";

export type UpgradeRequestRow = {
  id: string;
  tenantName: string;
  tenantSlug: string;
  fromPlan: string;
  toPlan: string;
  /** Human label for what was bought: the plan key, or the unlocked feature's name. */
  target: string;
  isFeatureUnlock: boolean;
  status: UpgradeRequestStatus;
  amountCents: number;
  creditCents: number;
  payMethod: string | null;
  proofUrl: string | null;
  createdAt: string;
};

export async function listUpgradeRequestsAction(): Promise<
  { rows: UpgradeRequestRow[] } | { error: string }
> {
  await requirePlatformUser();
  if (isDemoMode()) return { rows: [] };
  try {
    const rows = await prisma.upgradeRequest.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
      include: { tenant: { select: { name: true, slug: true } } },
    });
    return {
      rows: rows.map((r) => ({
        id: r.id,
        tenantName: r.tenant.name,
        tenantSlug: r.tenant.slug,
        fromPlan: r.fromPlan,
        toPlan: r.toPlan,
        ...targetLabel(r.toPlan),
        status: normalizeUpgradeStatus(r.status),
        amountCents: r.amountCents,
        creditCents: r.creditCents,
        payMethod: r.payMethod,
        proofUrl: r.proofUrl,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch {
    return { error: "Upgrade requests aren't available yet. Run db:push to add the table." };
  }
}

function targetLabel(toPlan: string): { target: string; isFeatureUnlock: boolean } {
  const t = parseUnlockTarget(toPlan);
  if (t.kind === "plan") return { target: t.plan, isFeatureUnlock: false };
  if (t.kind === "feature") return { target: `Unlock: ${t.label}`, isFeatureUnlock: true };
  return { target: `Unknown feature (${t.raw})`, isFeatureUnlock: true };
}

export async function decideUpgradeRequestAction(
  id: string,
  decision: "approved" | "rejected",
): Promise<{ ok: true } | { error: string }> {
  await requirePlatformUser();
  if (isDemoMode()) return { error: "Not available in demo mode." };

  const request = await prisma.upgradeRequest.findUnique({
    where: { id },
    include: { tenant: { select: { id: true, slug: true } } },
  });
  if (!request) return { error: "Request not found." };
  // Friendly-error pre-check. The race-proof guard is the conditional updateMany
  // inside the transaction below — this read is only here to fail fast/readably.
  if (!canTransitionUpgrade(normalizeUpgradeStatus(request.status), decision)) {
    return { error: "This request has already been decided." };
  }

  const target = parseUnlockTarget(request.toPlan);
  if (target.kind !== "plan") {
    return decideFeatureUnlock(request.id, request.tenant, request.fromPlan, target, decision);
  }

  // Resolve the target plan before opening the transaction (read-only), so a bad
  // plan key fails cleanly.
  let planId: string | null = null;
  if (decision === "approved") {
    const plan = await prisma.plan.findUnique({
      where: { key: request.toPlan },
      select: { id: true },
    });
    if (!plan) return { error: `The "${request.toPlan}" plan isn't set up in the database yet.` };
    planId = plan.id;
  }

  // Decide atomically. The status flip is a CONDITIONAL update guarded on the row
  // still being pending, so two concurrent decisions can't both apply — the
  // second sees count 0 and is rejected. On approval the plan flip + storefront
  // reactivation (status "active") land in the same transaction.
  try {
    const applied = await prisma.$transaction(async (tx) => {
      const flip = await tx.upgradeRequest.updateMany({
        where: { id, status: "pending" },
        data: { status: decision },
      });
      if (flip.count === 0) return false; // decided by a concurrent call
      if (decision === "approved" && planId) {
        await tx.tenant.update({
          where: { id: request.tenant.id },
          data: { planId, status: "active" },
        });
      }
      return true;
    });
    if (!applied) return { error: "This request has already been decided." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't apply the decision right now." };
  }

  // Bust the storefront caches (entitlements + trial state re-gate) and the
  // admin surfaces that show plan/MRR data.
  revalidateTenant(request.tenant.id, request.tenant.slug);
  revalidateTag("admin:data");
  revalidatePath("/admin");
  revalidatePath("/admin/upgrades");
  revalidatePath("/admin/tenants");
  return { ok: true };
}

/**
 * A feature unlock ("feature:<key>"). Approval flips the request (guarded on it
 * still being pending, so two clicks can't both apply), THEN grants the feature
 * through the one shared feature writer. If the grant fails the request goes
 * back to pending so the operator can retry — never "approved but not granted".
 */
async function decideFeatureUnlock(
  id: string,
  tenant: { id: string; slug: string },
  fromPlan: string,
  target: ReturnType<typeof parseUnlockTarget>,
  decision: "approved" | "rejected",
): Promise<{ ok: true } | { error: string }> {
  if (decision === "approved" && target.kind !== "feature") {
    return { error: "This request names a feature that no longer exists. Reject it instead." };
  }
  const flip = await prisma.upgradeRequest.updateMany({
    where: { id, status: "pending" },
    data: { status: decision },
  });
  if (flip.count === 0) return { error: "This request has already been decided." };

  if (decision === "approved" && target.kind === "feature") {
    try {
      // The plan may have changed since the request was filed: decide against today's plan.
      const current = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { plan: { select: { key: true } } } });
      const planKey = current?.plan.key ?? fromPlan;
      await applyFeatureWrites(tenant.id, [
        { key: target.key, enabled: true, matchesPlanDefault: planFeatureSet(planKey).has(target.key) },
      ]);
    } catch (e) {
      await prisma.upgradeRequest.updateMany({ where: { id }, data: { status: "pending" } });
      return { error: e instanceof Error ? e.message : "Couldn't switch the feature on. Try again." };
    }
  }

  revalidateTenant(tenant.id, tenant.slug);
  revalidateTag(`tenant:${tenant.id}:entitlements`);
  revalidateTag(`tenant:${tenant.id}:unlock-ai`);
  revalidatePath("/admin/upgrades");
  return { ok: true };
}

// ── Feature unlock prices (Super Admin → Upgrades) ──────────────────────────

export async function getUnlockSettingsAction(): Promise<UnlockSettings> {
  await requirePlatformUser();
  return getUnlockSettings();
}

export type UnlockTenantOption = { id: string; name: string; slug: string };

/** Every store, for the "Only selected stores" picker. */
export async function listUnlockTenantsAction(): Promise<UnlockTenantOption[]> {
  await requirePlatformUser();
  if (isDemoMode()) return [];
  try {
    return await prisma.tenant.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } });
  } catch {
    return [];
  }
}

/** Saves prices AND the retail / group buy / both audience in one row. */
export async function saveUnlockSettingsAction(input: UnlockSettings): Promise<{ ok: true } | { error: string }> {
  await requirePlatformUser();
  const value = normalizeUnlockSettings({
    enabled: input?.enabled,
    rollout: input?.rollout,
    tenantIds: input?.tenantIds,
    prices: input?.prices,
    audience: input?.audience,
    visible: input?.visible,
  });
  if (isDemoMode()) {
    saveDemoPlatformSetting(UNLOCK_PRICES_KEY, value);
  } else {
    try {
      await prisma.platformSetting.upsert({
        where: { key: UNLOCK_PRICES_KEY },
        update: { value: value as Prisma.InputJsonValue },
        create: { key: UNLOCK_PRICES_KEY, value: value as Prisma.InputJsonValue },
      });
    } catch {
      return { error: "Couldn't save the feature settings right now." };
    }
  }
  revalidateTag(platformSettingTag(UNLOCK_PRICES_KEY));
  revalidateTag(UNLOCK_SETTINGS_TAG);
  revalidatePath("/admin/upgrades");
  return { ok: true };
}
