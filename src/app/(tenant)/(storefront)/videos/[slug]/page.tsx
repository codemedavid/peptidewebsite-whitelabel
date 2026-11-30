// Per-video share link: https://<tenant-host>/videos/<key>
//
// Same reason as /protocols/<key> and /p/<slug>: a `#videos/<key>` fragment
// never reaches the server, so pasted into Messenger/Viber it previews as the
// bare store name. This route answers the crawler with the video's own title
// and (for YouTube) its thumbnail, then renders the REAL storefront opened on
// the Videos page at that video — the tenant's own design, header and cart.
//
// Covered by scripts/test-recon-videos.ts (pure helpers).

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getTenantId, getTenantIdOrNull } from "@/lib/tenant/headers";
import { getTenantContext } from "@/lib/tenant/context";
import { getEntitlements } from "@/lib/features/entitlements";
import { FEATURES } from "@/lib/features/catalog";
import { resolveEntitledPage } from "@/storefront/visibility";
import {
  findVideoIndexByLinkKey,
  normalizeReconPage,
  normalizeReconVideos,
  parseVideoUrl,
  type ReconVideo,
  type ReconVideosPage,
} from "@/lib/storefront/recon-videos";
import { StorefrontHome } from "../../storefront-home";

type VideosConfig = { reconVideos?: unknown; reconVideosPage?: unknown; showPageVideos?: boolean };

/** The tenant's videos, or null when the page is not shown (same gate as the storefront). */
async function loadVisibleVideos(
  tenantId: string,
): Promise<{ videos: ReconVideo[]; page: ReconVideosPage } | null> {
  const [{ branding }, entitlements] = await Promise.all([
    getTenantContext(tenantId),
    getEntitlements(tenantId),
  ]);
  const config = (branding?.config ?? {}) as VideosConfig;
  if (!resolveEntitledPage(entitlements.has(FEATURES.STORE_RECON_VIDEOS), config.showPageVideos)) return null;
  const videos = normalizeReconVideos(config.reconVideos);
  if (videos.length === 0) return null;
  return { videos, page: normalizeReconPage(config.reconVideosPage) };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenantId = await getTenantIdOrNull();
  if (!tenantId) return { title: "Store not found" };

  const loaded = await loadVisibleVideos(tenantId);
  if (!loaded) return {};

  const { tenant, settings } = await getTenantContext(tenantId);
  const storeName = settings?.storeName ?? tenant.name;
  const index = findVideoIndexByLinkKey(loaded.videos, decodeURIComponent(slug));
  // A renamed/removed video lands on the whole page — preview the page.
  if (index < 0) return { title: loaded.page.title, description: loaded.page.intro || undefined };

  const video = loaded.videos[index];
  const description = video.note?.slice(0, 200) || `${loaded.page.title} · ${storeName}`;
  const thumb = parseVideoUrl(video.url)?.thumbnail ?? null;
  const title = `${video.title} · ${storeName}`;

  return {
    title: video.title,
    description,
    openGraph: {
      title,
      description,
      type: "video.other",
      siteName: storeName,
      images: thumb ? [{ url: thumb, width: 480, height: 360, alt: video.title }] : undefined,
    },
    twitter: {
      card: thumb ? "summary_large_image" : "summary",
      title,
      description,
      images: thumb ? [thumb] : undefined,
    },
  };
}

export default async function SharedVideoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenantId = await getTenantId();
  if (!(await loadVisibleVideos(tenantId))) notFound();
  return <StorefrontHome initialVideo={decodeURIComponent(slug)} />;
}
