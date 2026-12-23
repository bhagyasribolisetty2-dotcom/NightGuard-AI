
import { createHash } from "node:crypto";

interface ScoutEvidence {
  totalIssues: number;
  qualityGate: string;
  repairTasks: unknown[];
}

interface SurgeonEvidence {
  taskId: string;
  branch: string;
  file: string;
  status: string;
  summary: string;
  sessionId: string;
  startedAt: string;
  completedAt: string;
  estimatedCostMicros: number | null;
  diff: string;
  tools: {
    calls: number;
    successes: number;
    errors: number;
    denials: number;
  };
}

interface GuardianEvidence {
  taskId: string;
  branch: string;
  file: string;
  status: string;
  integrityStatus?: string;
  diffSha256: string;
  checks: {
    name: string;
    passed: boolean;
  }[];
  integrityChecks?: {
    name: string;
    passed: boolean;
  }[];
  sonarVerification: string;
  humanApproval: string;
  mergeAllowed: boolean;
}

export function runReporter(
  scout: ScoutEvidence,
  surgeon: SurgeonEvidence,
  guardian: GuardianEvidence
) {
  if (
    surgeon.taskId !== guardian.taskId ||
    surgeon.branch !== guardian.branch ||
    surgeon.file !== guardian.file
  ) {
    throw new Error("Repair evidence does not match");
  }

  const diffHash = createHash("sha256")
    .update(surgeon.diff)
    .digest("hex");

  if (diffHash !== guardian.diffSha256) {
    throw new Error("Repair integrity mismatch");
  }

  if (
    surgeon.status !== "repaired_pending_verification" ||
    surgeon.tools.denials !== 0
  ) {
    throw new Error("Repair has unresolved safety concerns");
  }

  const localPassed =
    guardian.status === "local_verification_passed" &&
    guardian.checks.length === 3 &&
    guardian.checks.every(check => check.passed);

  const verificationPending =
    guardian.status === "verification_pending" &&
    guardian.integrityStatus === "integrity_verified" &&
    guardian.integrityChecks?.length === 4 &&
    guardian.integrityChecks.every(check => check.passed);

  const costUsd =
    surgeon.estimatedCostMicros === null
      ? null
      : surgeon.estimatedCostMicros / 1000000;

  return {
    agent: "Reporter",
    version: "1.0",
    generatedAt: new Date().toISOString(),

    status: localPassed
      ? "awaiting_remote_verification"
      : verificationPending
        ? "verification_pending"
        : "review_required",

    overview: {
      detectedIssues: scout.totalIssues,
      plannedTasks: scout.repairTasks.length,
      repairsGenerated: 1,
      locallyVerified: localPassed ? 1 : 0,
      mergedRepairs: 0
    },

    scout: {
      originalQualityGate: scout.qualityGate
    },

    repair: {
      taskId: surgeon.taskId,
      branch: surgeon.branch,
      file: surgeon.file,
      summary: surgeon.summary,
      sessionId: surgeon.sessionId,
      durationSeconds:
        (Date.parse(surgeon.completedAt) -
         Date.parse(surgeon.startedAt)) / 1000,
      diffSha256: diffHash
    },

    verification: {
      localStatus: guardian.status,
      integrityStatus: guardian.integrityStatus ?? "unknown",
      integrityChecks: guardian.integrityChecks ?? [],
      checks: guardian.checks.map(check => ({
        name: check.name,
        passed: check.passed
      })),
      sonarStatus: guardian.sonarVerification
    },

    safety: {
      deniedToolCalls: surgeon.tools.denials,
      toolCalls: surgeon.tools.calls,
      humanApproval: guardian.humanApproval,
      mergeAllowed: false
    },

    cost: {
      estimatedTirionUsd: costUsd
    },

    nextAction: localPassed
      ? "Verify repaired revision with SonarQube and request human approval"
      : verificationPending
        ? "Run build and tests in an isolated verification environment before considering the repair verified"
        : "Investigate failed verification or integrity checks"
  };
}
