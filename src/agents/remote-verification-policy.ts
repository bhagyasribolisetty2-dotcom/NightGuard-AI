export interface RemoteVerificationEvidence {
  repository: string;
  pullRequest: number;
  branch: string;
  commit: string;
  baseCommit: string;

  observedCommit: string;
  observedBaseCommit: string;
  observedBranch: string;

  pullRequestState: string;
  isDraft: boolean;
  isCrossRepository: boolean;

  ciStatus: string;
  ciConclusion: string | null;
  ciRevision: string;

  sonarStatus: string;
  sonarRevision: string | null;
}

export function evaluateRemoteVerification(
  evidence: RemoteVerificationEvidence
) {
  const result = (status: string, reason: string) => ({
    status,
    reason,
    repository: evidence.repository,
    pullRequest: evidence.pullRequest,
    commit: evidence.commit,
    baseCommit: evidence.baseCommit,
    humanApproval: status === "remote_verification_passed"
      ? "pending"
      : "not_requested",
    mergeAllowed: false,
    verifiedAt: new Date().toISOString()
  });

  const validRevision = (value: string) =>
    /^[a-f0-9]{40}$/.test(value);

  if (
    !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/
      .test(evidence.repository) ||
    !Number.isSafeInteger(evidence.pullRequest) ||
    evidence.pullRequest < 1 ||
    !/^repair\/[a-zA-Z0-9_-]+$/.test(evidence.branch) ||
    !validRevision(evidence.commit) ||
    !validRevision(evidence.baseCommit) ||
    evidence.commit === evidence.baseCommit
  ) {
    return result(
      "verification_blocked",
      "Invalid repair identity"
    );
  }

  if (
    evidence.pullRequestState !== "OPEN" ||
    evidence.isDraft !== true ||
    evidence.isCrossRepository !== false
  ) {
    return result(
      "verification_blocked",
      "Unsafe pull request state"
    );
  }

  if (
    evidence.observedCommit !== evidence.commit ||
    evidence.observedBaseCommit !== evidence.baseCommit ||
    evidence.observedBranch !== evidence.branch
  ) {
    return result(
      "verification_stale",
      "Repair or base revision changed"
    );
  }

  if (evidence.ciRevision !== evidence.commit) {
    return result(
      "verification_stale",
      "CI revision does not match repair commit"
    );
  }

  if (evidence.ciStatus !== "completed") {
    return result(
      "verification_pending",
      "Waiting for CI completion"
    );
  }

  if (evidence.ciConclusion !== "success") {
    return result(
      "remote_verification_failed",
      "GitHub CI did not pass"
    );
  }

  if (evidence.sonarStatus === "ERROR") {
    return result(
      "remote_verification_failed",
      "SonarQube quality gate failed"
    );
  }

  if (evidence.sonarStatus !== "OK") {
    return result(
      "verification_pending",
      "SonarQube quality gate is unavailable"
    );
  }

  if (evidence.sonarRevision !== evidence.commit) {
    return result(
      "verification_blocked",
      "SonarQube revision is not verified"
    );
  }

  return result(
    "remote_verification_passed",
    "Exact repair revision passed CI and SonarQube"
  );
}
