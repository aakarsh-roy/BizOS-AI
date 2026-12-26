/**
 * What a plan includes, for explaining a choice before it is refused. The server decides
 * (backend/app/services/plans.py) and does not send these flags, so keep both in step.
 */
export type PlanFeature = "resync" | "integrations" | "hide_brand";

const MISSING: Record<string, PlanFeature[]> = {
  free: ["resync", "integrations", "hide_brand"],
  starter: ["integrations", "hide_brand"],
};

export function planIncludes(plan: string, feature: PlanFeature): boolean {
  return !MISSING[plan]?.includes(feature);
}
