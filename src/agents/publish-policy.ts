import { createHash } from "node:crypto";

export interface PublishEvidence {
  revisionSafety: {
    verified: boolean;
    revision?: string;
  };

  repair: {
    status: string;
    taskId: string;
    branch: string;
    workspace: string;
    file: string;
    diff: string;
    tools: {
      denials: number;
    };
    permissions: {
      mode: string;
      auto_approved: number;
      denied: number;
    };
  };

  verification: {
    status: string;
    taskId: string;
    branch: string;
    workspace: string;
    file: string;
    baseCommit: string;
    diffSha256: string;
    checks: {
      name: string;
      passed: boolean;
    }[];
  };
}

export function assertPublishable(
  evidence: PublishEvidence
): void {
  const {
    revisionSafety,
    repair,
    verification
  } = evidence;

  if (
    revisionSafety.verified !== true ||
    !revisionSafety.revision ||
    !/^[a-f0-9]{40}$/.test(revisionSafety.revision) ||
    revisionSafety.revision !== verification.baseCommit
  ) {
    throw new Error("Unverified base revision");
  }

  if (
    repair.status !== "repaired_pending_verification" ||
    verification.status !== "local_verification_passed"
  ) {
    throw new Error("Repair has not passed verification");
  }

  if (
    repair.taskId !== verification.taskId ||
    repair.branch !== verification.branch ||
    repair.workspace !== verification.workspace ||
    repair.file !== verification.file
  ) {
    throw new Error("Repair evidence mismatch");
  }

  if (
    !/^repair\/[a-zA-Z0-9_-]+$/.test(repair.branch)
  ) {
    throw new Error("Unsafe publishing branch");
  }

  if (
    !/^src\/[a-zA-Z0-9_/-]+\.ts$/.test(repair.file) ||
    !repair.diff.trim()
  ) {
    throw new Error("Invalid repair content");
  }

  if (
    repair.tools.denials !== 0 ||
    repair.permissions.denied !== 0 ||
    repair.permissions.auto_approved !== 0 ||
    repair.permissions.mode !== "fail-on-ask"
  ) {
    throw new Error("Unresolved repair safety concerns");
  }

  const hash = createHash("sha256")
    .update(repair.diff)
    .digest("hex");

  if (hash !== verification.diffSha256) {
    throw new Error("Repair diff hash mismatch");
  }

  const requiredChecks = [
    "Dependency installation",
    "TypeScript validation",
    "Automated tests"
  ];

  if (
    verification.checks.length !== requiredChecks.length ||
    !requiredChecks.every(name =>
      verification.checks.some(
        check =>
          check.name === name &&
          check.passed === true
      )
    )
  ) {
    throw new Error("Required verification checks failed");
  }
}
