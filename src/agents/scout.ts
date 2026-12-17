import { SonarQubeClient } from "../integrations/sonarqube.js";

const severityRank: Record<string, number> = {
  BLOCKER: 5,
  CRITICAL: 4,
  MAJOR: 3,
  MINOR: 2,
  INFO: 1
};

export async function runScout() {
  const startedAt = new Date().toISOString();

  console.log(`[${startedAt}] [SCOUT] Agent started`);
  console.log("[SCOUT] Connecting to SonarQube Cloud...");

  const sonar = new SonarQubeClient();

  const [issues, qualityGate] = await Promise.all([
    sonar.getIssues(),
    sonar.getQualityGate()
  ]);

  const prioritized = [...issues].sort(
    (a, b) =>
      (severityRank[b.severity ?? ""] ?? 0) -
      (severityRank[a.severity ?? ""] ?? 0)
  );

  const report = {
    agent: "Scout",
    status: "completed",
    startedAt,
    completedAt: new Date().toISOString(),
    totalIssues: issues.length,
    qualityGate: qualityGate.projectStatus.status,
    issues: prioritized
  };

  console.log("[SCOUT] Issues detected:", report.totalIssues);
  console.log("[SCOUT] Quality gate:", report.qualityGate);
  console.log("[SCOUT] Investigation completed");

  return report;
}
