"use server";

// Store-admin saves for the "information hub" extras:
//   • Reconstitution Videos  → branding.config.reconVideos / reconVideosPage / showPageVideos
//   • Needle size choice     → branding.config.needleChoice
//
// Both re-check the operator grant server-side (the admin hides the panels, but
// a hidden panel is not a permission) and re-normalize everything through the
// shared pure cores, so the storefront can only ever read clean config.
// Read-modify-write via patchBrandingConfig, like every other branding save.

import { getTenantSlug } from "@/lib/tenant/headers";
import { patchBrandingConfig } from "@/lib/tenant/branding-config-write";
import { revalidateTenant } from "@/lib/tenant/revalidate";
import { requireStaffPermission } from "@/lib/auth/staff-guard";
import { hasFeature } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { normalizeReconPage, normalizeReconVideos } from "@/lib/storefront/recon-videos";
import { normalizeNeedleChoice } from "@/lib/storefront/needle-choice";
import { getTenantUploadAuth, isImageKitConfigured } from "@/lib/imagekit/server";
import type { ActionResult } from "@/actions/storefront-admin";

const NO_ACCESS = "You don't have permission to do that.";
const NOT_ENABLED = "This feature isn't enabled for your store yet.";

export async function saveReconVideosAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireStaffPermission("videos");
  if (!ctx) return { error: NO_ACCESS };
  if (!(await hasFeature(ctx.tenantId, FEATURES.STORE_RECON_VIDEOS))) return { error: NOT_ENABLED };

  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  try {
    await patchBrandingConfig(ctx.tenantId, {
      reconVideos: normalizeReconVideos(o.videos),
      reconVideosPage: normalizeReconPage(o.page),
      showPageVideos: o.showPage !== false,
    });
  } catch {
    return { error: "Couldn't save your videos. Please try again." };
  }
  revalidateTenant(ctx.tenantId, await getTenantSlug());
  return { ok: true };
}

export type VideoUploadAuth = {
  publicKey: string;
  token: string;
  expire: number;
  signature: string;
  folder: string;
  checks: string;
};

/**
 * Signed, tenant-scoped auth for ONE direct browser → ImageKit video upload.
 * Videos are far past the 4.5 MB server-action body cap, so the bytes skip our
 * server; the folder (and the folder check) are dictated here from the session.
 */
export async function getReconVideoUploadAuthAction(): Promise<{ auth: VideoUploadAuth } | { error: string }> {
  const ctx = await requireStaffPermission("videos");
  if (!ctx) return { error: NO_ACCESS };
  if (!(await hasFeature(ctx.tenantId, FEATURES.STORE_RECON_VIDEOS))) return { error: NOT_ENABLED };
  if (!isImageKitConfigured()) return { error: "Video upload isn't set up on this server. Paste a link instead." };
  try {
    const a = await getTenantUploadAuth(ctx.tenantId);
    const folder = `${a.folder}/videos`;
    return {
      auth: { publicKey: a.publicKey, token: a.token, expire: a.expire, signature: a.signature, folder, checks: a.checks },
    };
  } catch {
    return { error: "Couldn't start the upload. Please try again." };
  }
}

export async function saveNeedleChoiceAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireStaffPermission("needle");
  if (!ctx) return { error: NO_ACCESS };
  if (!(await hasFeature(ctx.tenantId, FEATURES.STORE_NEEDLE_CHOICE))) return { error: NOT_ENABLED };

  try {
    await patchBrandingConfig(ctx.tenantId, { needleChoice: normalizeNeedleChoice(input) });
  } catch {
    return { error: "Couldn't save the needle options. Please try again." };
  }
  revalidateTenant(ctx.tenantId, await getTenantSlug());
  return { ok: true };
}
