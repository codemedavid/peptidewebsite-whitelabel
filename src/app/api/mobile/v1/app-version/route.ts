import { latestAppVersions } from "@/lib/mobile/app-version";
import { ok } from "@/lib/mobile/http";

// GET /api/mobile/v1/app-version: the newest PepWorld release per platform.
// Public (no session): the app asks on launch, signed in or not, to show
// "PepWorld has a new update". Nothing private is in it.
export async function GET() {
  return ok(await latestAppVersions());
}
