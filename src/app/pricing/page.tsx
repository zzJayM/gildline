import { PricingPlans } from "@/components/PricingPlans";
import { PublicFrame } from "@/components/PublicFrame";
import { loadActorFromRequest } from "@/lib/session";
import { billingStatus, listEnterpriseInquiries } from "@/lib/store";

export default async function PricingPage() {
  const actor = await loadActorFromRequest();
  if (!actor) {
    return (
      <PublicFrame>
        <div className="public-section">
          <PricingPlans />
        </div>
      </PublicFrame>
    );
  }

  const [status, inquiries] = await Promise.all([billingStatus(), listEnterpriseInquiries()]);
  return <PricingPlans status={status} inquiries={inquiries} />;
}
