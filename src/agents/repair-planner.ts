import type {
  SonarIssue,
  QualityGateCondition,
  RepairTask
} from "../types/issue.js";

const impactRank: Record<string, number> = {
  BLOCKER: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 2,
  INFO: 1
};

const priorityRank = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

export function createRepairTasks(
  issues: SonarIssue[],
  conditions: QualityGateCondition[]
): RepairTask[] {
  const tasks: RepairTask[] = [];

  for (const issue of issues) {
    const security =
      issue.type === "VULNERABILITY" ||
      issue.impacts?.some(
        impact => impact.softwareQuality === "SECURITY"
      ) === true;

    const severity = Math.max(
      0,
      ...(issue.impacts ?? []).map(
        impact => impactRank[impact.severity] ?? 0
      )
    );

    let priority: RepairTask["priority"] = "medium";

    if (severity >= 5 || issue.severity === "BLOCKER") {
      priority = "critical";
    } else if (
      severity >= 4 || issue.severity === "CRITICAL"
    ) {
      priority = "high";
    } else if (
      severity === 2 || issue.severity === "MINOR"
    ) {
      priority = "low";
    }

    const prefix = `${issue.project}:`;

    tasks.push({
      id: `issue-${issue.key}`,
      category: security ? "security" : "code",
      priority,
      description: issue.message,
      file: issue.component.startsWith(prefix)
        ? issue.component.slice(prefix.length)
        : undefined,
      line: issue.line,
      rule: issue.rule,
      issueKey: issue.key,
      requiresReview: true
    });
  }

  for (const condition of conditions) {
    if (condition.status !== "ERROR") {
      continue;
    }

    const metric = condition.metricKey;

    // Avoid duplicating the security tasks already created.
    if (
      metric === "new_security_rating" &&
      tasks.some(task => task.category === "security")
    ) {
      continue;
    }

    const category =
      metric.includes("coverage") ? "coverage" :
      metric.includes("duplicated") ? "duplication" :
      "quality";

    tasks.push({
      id: `metric-${metric}`,
      category,
      priority: "high",
      description:
        `Investigate and resolve failed metric: ${metric}`,
      metric,
      actualValue: condition.actualValue,
      requiredValue: condition.errorThreshold,
      requiresReview: true
    });
  }

  return tasks.sort(
    (a, b) =>
      priorityRank[b.priority] - priorityRank[a.priority]
  );
}
