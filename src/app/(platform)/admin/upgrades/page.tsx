import { requirePlatformUser } from "@/lib/auth/session";
import { listUpgradeRequestsAction, getUnlockSettingsAction, listUnlockTenantsAction } from "@/actions/admin-upgrades";
import { UpgradeRequestsManager } from "@/components/admin/pages/UpgradeRequestsManager";

export const dynamic = "force-dynamic";

export default async function UpgradeRequestsPage() {
  await requirePlatformUser();
  const [result, settings, tenants] = await Promise.all([
    listUpgradeRequestsAction(),
    getUnlockSettingsAction(),
    listUnlockTenantsAction(),
  ]);
  const rows = "rows" in result ? result.rows : [];
  const loadError = "error" in result ? result.error : undefined;
  return <UpgradeRequestsManager initial={rows} loadError={loadError} settings={settings} tenants={tenants} />;
}
