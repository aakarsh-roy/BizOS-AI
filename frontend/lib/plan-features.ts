import type { PlanFeature, Workspace } from "@/types";

/** What the plan includes, for explaining a choice before the server refuses it. */
export function planIncludes(workspace: Workspace, feature: PlanFeature): boolean {
  return workspace.plan_features.includes(feature);
}
