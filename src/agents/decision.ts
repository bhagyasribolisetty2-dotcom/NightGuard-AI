import type { RepairTask, QualityGateCondition } from "../types/issue.js";

export interface DecisionEvidence {
  totalIssues: number;
  qualityGate: string;
  analysisAvailable: boolean;
  failedConditions: QualityGateCondition[];
  repairTasks: RepairTask[];
}

export type NightGuardDecision =
  | { action: "repair"; task: RepairTask }
  | {
      action: "skip";
      status:
        | "repository_clean"
        | "review_required"
        | "analysis_unavailable";
      reason: string;
    };

export function decideNextAction(
  scout: DecisionEvidence
): NightGuardDecision {
  if (
    !scout.analysisAvailable ||
    scout.qualityGate === "NONE"
  ) {
    return {
      action: "skip",
      status: "analysis_unavailable",
      reason: "No computed SonarQube analysis is available."
    };
  }

  if (
    scout.totalIssues === 0 &&
    scout.qualityGate === "OK" &&
    scout.repairTasks.length === 0 &&
    scout.failedConditions.length === 0
  ) {
    return {
      action: "skip",
      status: "repository_clean",
      reason: "No issues or failed quality conditions detected."
    };
  }

  const task = scout.repairTasks.find(item =>
    item.category === "code" &&
    item.rule === "typescript:S7737" &&
    typeof item.file === "string" &&
    /^src\/[a-zA-Z0-9_/-]+\.ts$/.test(item.file) &&
    typeof item.line === "number" &&
    Number.isInteger(item.line) &&
    item.line > 0
  );

  if (task) {
    return { action: "repair", task };
  }

  return {
    action: "skip",
    status: "review_required",
    reason: "Detected findings require manual investigation."
  };
}
