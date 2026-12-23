import { SonarQubeClient } from "../integrations/sonarqube.js";
import { createRepairTasks } from "./repair-planner.js";
import type { AnalysisTarget, SonarIssue } from "../types/issue.js";

const DEFAULT_TARGET: AnalysisTarget = { kind: "default" };

function normalizeProjectFolder(value: string): string {
  const folder = value.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");

  if (
    !folder ||
    folder.split("/").some(part => !part || part === "." || part === "..") ||
    folder.startsWith("/")
  ) {
    throw new Error("NIGHTGUARD_PROJECT_FOLDER must be a safe relative folder path.");
  }

  return folder;
}

function belongsToProjectFolder(
  issue: SonarIssue,
  projectFolder: string
): boolean {
  const prefix = `${issue.project}:`;

  // Fail closed when SonarQube does not provide the expected project:path format.
  if (!issue.component.startsWith(prefix)) {
    return false;
  }

  const filePath = issue.component
    .slice(prefix.length)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");

  if (
    !filePath ||
    filePath.split("/").some(part => part === "." || part === "..")
  ) {
    return false;
  }

  return (
    filePath === projectFolder ||
    filePath.startsWith(`${projectFolder}/`)
  );
}

export async function runScout(
  target: AnalysisTarget = DEFAULT_TARGET
) {
  const startedAt = new Date().toISOString();
  const configuredFolder = process.env.NIGHTGUARD_PROJECT_FOLDER?.trim();
  const projectFolder = configuredFolder
    ? normalizeProjectFolder(configuredFolder)
    : undefined;

  console.log(`[${startedAt}] [SCOUT] Agent started`);
  console.log("[SCOUT] Target:", JSON.stringify(target));
  console.log("[SCOUT] Project folder:", projectFolder ?? "entire repository");
  console.log("[SCOUT] Connecting to SonarQube Cloud...");

  const sonar = new SonarQubeClient();

  const [repositoryIssues, qualityGate] = await Promise.all([
    sonar.getIssues(target),
    sonar.getQualityGate(target)
  ]);

  const issues = projectFolder
    ? repositoryIssues.filter(issue =>
        belongsToProjectFolder(issue, projectFolder)
      )
    : repositoryIssues;

  const conditions = qualityGate.projectStatus.conditions;

  const failedConditions = conditions.filter(
    condition => condition.status === "ERROR"
  );

  // Quality-gate metrics are project-wide. Do not turn them into
  // folder-specific repair tasks when a folder scope is selected.
  const repairTasks = createRepairTasks(
    issues,
    projectFolder ? [] : failedConditions
  );

  const report = {
    agent: "Scout",
    version: "2.1",
    status: "completed",
    target,
    scope: projectFolder ?? "entire repository",
    startedAt,
    completedAt: new Date().toISOString(),
    totalRepositoryIssues: repositoryIssues.length,
    totalIssues: issues.length,
    excludedIssues: repositoryIssues.length - issues.length,
    qualityGate: qualityGate.projectStatus.status,
    qualityGateScope: "entire repository",
    analysisAvailable:
      qualityGate.projectStatus.status !== "NONE",
    failedConditions,
    conditions,
    issues,
    repairTasks
  };

  console.log("[SCOUT] Repository issues:", repositoryIssues.length);
  console.log("[SCOUT] Issues in selected scope:", issues.length);
  console.log("[SCOUT] Excluded issues:", report.excludedIssues);
  console.log("[SCOUT] Quality gate:", report.qualityGate);
  console.log("[SCOUT] Failed project-wide conditions:", failedConditions.length);
  console.log("[SCOUT] Repair tasks:", repairTasks.length);

  if (!report.analysisAvailable) {
    console.warn("[SCOUT] No computed quality gate available");
  }

  if (projectFolder && failedConditions.length > 0) {
    console.warn(
      "[SCOUT] Project-wide quality-gate conditions are reported but excluded from folder-scoped repair planning."
    );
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
