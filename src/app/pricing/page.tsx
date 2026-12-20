import { PricingPlans } from "@/components/PricingPlans";
import { PublicFrame } from "@/components/PublicFrame";
import { paidPlanId } from "@/lib/billing";
import { loadActorFromRequest } from "@/lib/session";
import { billingStatus, listEnterpriseInquiries } from "@/lib/store";

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const selectedPlan = paidPlanId((await searchParams).plan);
  const actor = await loadActorFromRequest();
  if (!actor) {
    return (
      <PublicFrame>
        <div className="public-section">
          <PricingPlans selectedPlan={selectedPlan} />
        </div>
      </PublicFrame>
    );
  }

  const [status, inquiries] = await Promise.all([billingStatus(), listEnterpriseInquiries()]);
  return <PricingPlans status={status} inquiries={inquiries} selectedPlan={selectedPlan} />;
}
