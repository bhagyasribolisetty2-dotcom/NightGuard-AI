import { SonarQubeClient } from "../integrations/sonarqube.js";
import { createRepairTasks } from "./repair-planner.js";
import type { AnalysisTarget } from "../types/issue.js";

const DEFAULT_TARGET: AnalysisTarget = { kind: "default" };

export async function runScout(
  target: AnalysisTarget = DEFAULT_TARGET
) {
  const startedAt = new Date().toISOString();

  console.log(`[${startedAt}] [SCOUT] Agent started`);
  console.log("[SCOUT] Target:", JSON.stringify(target));
  console.log("[SCOUT] Connecting to SonarQube Cloud...");

  const sonar = new SonarQubeClient();

  const [issues, qualityGate] = await Promise.all([
    sonar.getIssues(target),
    sonar.getQualityGate(target)
  ]);

  const conditions = qualityGate.projectStatus.conditions;

  const failedConditions = conditions.filter(
    condition => condition.status === "ERROR"
  );

  const repairTasks = createRepairTasks(
    issues,
    failedConditions
  );

  const report = {
    agent: "Scout",
    version: "2.0",
    status: "completed",
    target,
    startedAt,
    completedAt: new Date().toISOString(),
    totalIssues: issues.length,
    qualityGate: qualityGate.projectStatus.status,
    analysisAvailable:
      qualityGate.projectStatus.status !== "NONE",
    failedConditions,
    conditions,
    issues,
    repairTasks
  };

  console.log("[SCOUT] Issues detected:", issues.length);
  console.log("[SCOUT] Quality gate:", report.qualityGate);
  console.log("[SCOUT] Failed conditions:", failedConditions.length);
  console.log("[SCOUT] Repair tasks:", repairTasks.length);

  if (!report.analysisAvailable) {
    console.warn("[SCOUT] No computed quality gate available");
  }

  for (const task of repairTasks) {
    console.log(
      `[SCOUT] [${task.priority.toUpperCase()}]`,
      task.category,
      task.description
    );
  }

  console.log("[SCOUT] Investigation completed");

  return report;
}
