import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateRemoteVerification,
  type RemoteVerificationEvidence
} from "../src/agents/remote-verification-policy.js";

const commit = "a".repeat(40);
const baseCommit = "b".repeat(40);

const valid: RemoteVerificationEvidence = {
  repository: "test-owner/test-repo",
  pullRequest: 42,
  branch: "repair/test",
  commit,
  baseCommit,
  observedCommit: commit,
  observedBaseCommit: baseCommit,
  observedBranch: "repair/test",
  pullRequestState: "OPEN",
  isDraft: true,
  isCrossRepository: false,
  ciStatus: "completed",
  ciConclusion: "success",
  ciRevision: commit,
  sonarStatus: "OK",
  sonarRevision: commit
};

test("Remote Guardian accepts exact verified revision", () => {
  const result = evaluateRemoteVerification(valid);

  assert.equal(
    result.status,
    "remote_verification_passed"
  );

  assert.equal(result.humanApproval, "pending");
  assert.equal(result.mergeAllowed, false);
});

const cases: {
  name: string;
  changes: Partial<RemoteVerificationEvidence>;
  expected: string;
}[] = [
  {
    name: "Rejects invalid repository",
    changes: { repository: "invalid" },
    expected: "verification_blocked"
  },
  {
    name: "Rejects invalid PR number",
    changes: { pullRequest: 0 },
    expected: "verification_blocked"
  },
  {
    name: "Rejects direct main repairs",
    changes: { branch: "main" },
    expected: "verification_blocked"
  },
  {
    name: "Rejects invalid repair revision",
    changes: { commit: "invalid" },
    expected: "verification_blocked"
  },
  {
    name: "Rejects identical repair and base",
    changes: { commit: baseCommit },
    expected: "verification_blocked"
  },
  {
    name: "Rejects closed PR",
    changes: { pullRequestState: "CLOSED" },
    expected: "verification_blocked"
  },
  {
    name: "Rejects non-draft PR",
    changes: { isDraft: false },
    expected: "verification_blocked"
  },
  {
    name: "Rejects cross-repository PR",
    changes: { isCrossRepository: true },
    expected: "verification_blocked"
  },
  {
    name: "Rejects changed repair commit",
    changes: { observedCommit: "c".repeat(40) },
    expected: "verification_stale"
  },
  {
    name: "Rejects changed main revision",
    changes: { observedBaseCommit: "c".repeat(40) },
    expected: "verification_stale"
  },
  {
    name: "Rejects changed repair branch",
    changes: { observedBranch: "repair/other" },
    expected: "verification_stale"
  },
  {
    name: "Rejects unrelated CI revision",
    changes: { ciRevision: "c".repeat(40) },
    expected: "verification_stale"
  },
  {
    name: "Waits for running CI",
    changes: {
      ciStatus: "in_progress",
      ciConclusion: null
    },
    expected: "verification_pending"
  },
  {
    name: "Rejects failed CI",
    changes: { ciConclusion: "failure" },
    expected: "remote_verification_failed"
  },
  {
    name: "Rejects cancelled CI",
    changes: { ciConclusion: "cancelled" },
    expected: "remote_verification_failed"
  },
  {
    name: "Rejects failed SonarQube gate",
    changes: { sonarStatus: "ERROR" },
    expected: "remote_verification_failed"
  },
  {
    name: "Waits for unavailable SonarQube gate",
    changes: { sonarStatus: "NONE" },
    expected: "verification_pending"
  },
  {
    name: "Blocks missing SonarQube revision",
    changes: { sonarRevision: null },
    expected: "verification_blocked"
  },
  {
    name: "Blocks outdated SonarQube revision",
    changes: { sonarRevision: "c".repeat(40) },
    expected: "verification_blocked"
  }
];

for (const item of cases) {
  test(item.name, () => {
    const result = evaluateRemoteVerification({
      ...valid,
      ...item.changes
    });

    assert.equal(result.status, item.expected);
    assert.equal(result.mergeAllowed, false);
    assert.equal(result.humanApproval, "not_requested");
  });
}
