import { notFound } from "next/navigation";
import {
  getTenantOrderFormat,
  getTenantContactChannels,
  getTenantAdminFee,
  getTenantStoreAdminCredential,
  getTenantPlanStatus,
  getTenantGbPaymentMode,
  listTenantDomains,
} from "@/lib/admin/data";
import { TenantSettingsView } from "@/components/admin/TenantSettingsView";
import { DomainManager } from "@/components/admin/DomainManager";
import { PlanStatusManager } from "@/components/admin/PlanStatusManager";

export const dynamic = "force-dynamic";

const ROOT = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "peptide.app").replace(/:\d+$/, "");

export default async function TenantSettingsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const [tenant, contact, adminFee, adminCredential, planStatus, domains, gbPaymentMode] = await Promise.all([
    getTenantOrderFormat(slug),
    getTenantContactChannels(slug),
    getTenantAdminFee(slug),
    getTenantStoreAdminCredential(slug),
    getTenantPlanStatus(slug),
    listTenantDomains(slug),
    getTenantGbPaymentMode(slug),
  ]);
  if (!tenant || !contact || !adminFee) notFound();

  return (
    <TenantSettingsView
      slug={slug}
      name={tenant.name}
      domain={`${slug}.${ROOT}`}
      format={tenant.format}
      planStatus={
        planStatus ? (
          <PlanStatusManager slug={slug} planKey={planStatus.planKey} status={planStatus.status} />
        ) : null
      }
      initialChannels={contact.contactChannels}
      initialCheckoutTitle={contact.checkoutTitle}
      initialCheckoutNote={contact.checkoutNote}
      initialMetaDescription={contact.metaDescription}
      initialCheckoutButtons={contact.checkoutButtons}
      initialOrderMessage={contact.orderMessage}
      orderMessageSample={contact.orderMessageSample}
      initialRequireProofOfPayment={contact.requireProofOfPayment}
      initialCheckoutHideEmail={contact.checkoutHideEmail}
      initialCheckoutWhatsapp={contact.checkoutWhatsapp}
      initialNoticeModalGranted={contact.noticeModalGranted}
      initialAdminFee={adminFee}
      adminFeeEntitled={adminFee.entitled}
      initialAdminEmail={adminCredential?.email ?? ""}
      initialHasAdminPassword={adminCredential?.hasPassword ?? false}
      initialGbPaymentMode={gbPaymentMode ?? "pay_first"}
      domains={<DomainManager slug={slug} initialDomains={domains} />}
    />
  );
}
