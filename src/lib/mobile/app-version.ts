import "server-only";

import type { AppVersionResponse } from "./contract";

// What the newest PepWorld app is, per platform, so an older app can tell
// its user "PepWorld has a new update" (mobile/src/features/app-update).
//
// iOS reads the live App Store listing (Apple's public lookup), so the notice
// appears on its own the moment a release is actually downloadable, never
// before: no step to remember on release day. Android is opt-in through
// MOBILE_ANDROID_LATEST_VERSION, because Play releases are not in lockstep
// with iOS (an unset value means no Android notice).

const ASC_APP_ID = "6818043518";
const IOS_STORE_URL = `https://apps.apple.com/app/id${ASC_APP_ID}`;
const ANDROID_STORE_URL = "https://play.google.com/store/apps/details?id=store.pepweb.admin";
const LOOKUP_URL = `https://itunes.apple.com/lookup?id=${ASC_APP_ID}`;
/** Apple's lookup is cached this long (seconds) across all requests. */
const LOOKUP_REVALIDATE_S = 3600;
const LOOKUP_TIMEOUT_MS = 4000;
const VERSION_RE = /^\d+(\.\d+){0,3}$/;

function cleanVersion(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return VERSION_RE.test(s) ? s : null;
}

/** The version live on the App Store, or null if Apple can't be reached. */
async function liveIosVersion(): Promise<string | null> {
  try {
    const res = await fetch(LOOKUP_URL, {
      next: { revalidate: LOOKUP_REVALIDATE_S },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { results?: Array<{ version?: unknown }> };
    return cleanVersion(body.results?.[0]?.version);
  } catch (e) {
    console.error("[app-version] App Store lookup failed", e);
    return null;
  }
}

export async function latestAppVersions(): Promise<AppVersionResponse> {
  return {
    ios: { latest: await liveIosVersion(), url: IOS_STORE_URL },
    android: { latest: cleanVersion(process.env.MOBILE_ANDROID_LATEST_VERSION), url: ANDROID_STORE_URL },
  };
}
