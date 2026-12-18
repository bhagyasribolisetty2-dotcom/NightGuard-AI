import test from "node:test";
import assert from "node:assert/strict";

import {
  validateTrustedEvidence,
  type TrustedEvidenceInput
} from "../src/agents/trusted-evidence.js";

const commit = "a".repeat(40);
const repository = "test-owner/test-repo";
const project = "test-project";

function fixture(): TrustedEvidenceInput {
  return {
    repository,
    project,
    pullRequest: 42,
    branch: "repair/test",
    commit,

    runs: {
      total_count: 1,
      workflow_runs: [{
        id: 123,
        workflow_id: 458123611,
        event: "pull_request",
        status: "completed",
        conclusion: "success",
        head_sha: commit,
        head_branch: "repair/test",
        path: ".github/workflows/build.yml",
        run_attempt: 1,
        created_at: "2026-12-18T10:00:00Z"
      }]
    },

    checks: {
      total_count: 2,
      check_runs: [
        {
          id: 456,
          name: "Build, Test and Analyze",
          status: "completed",
          conclusion: "success",
          head_sha: commit,
          app: {
            id: 15368,
            slug: "github-actions"
          },
          details_url:
            `https://github.com/${repository}/actions/runs/123/job/456`,
          completed_at: "2026-12-18T10:03:00Z"
        },
        {
          id: 789,
          name: "SonarCloud Code Analysis",
          status: "completed",
          conclusion: "success",
          head_sha: commit,
          app: {
            id: 12526,
            slug: "sonarqubecloud"
          },
          details_url:
            `https://sonarcloud.io/dashboard?id=${project}&pullRequest=42`,
          completed_at: "2026-12-18T10:02:00Z"
        }
      ]
    },

    analysis: {
      pullRequest: 42,
      branch: "repair/test",
      base: "main",
      target: "main",
      url: `https://github.com/${repository}/pull/42`,
      revision: commit,
      qualityGate: "OK",
      analysisDate: "2026-12-18T10:01:00Z"
    }
  };
}

test("Accepts trusted exact revision evidence", () => {
  const result = validateTrustedEvidence(fixture());

  assert.equal(result.trusted, true);
  assert.equal(result.mergeAllowed, false);
});

const cases: [
  string,
  (input: TrustedEvidenceInput) => void
][] = [
  ["Invalid commit", x => {
    x.commit = "invalid";
  }],
  ["Invalid PR number", x => {
    x.pullRequest = 0;
  }],
  ["Incomplete workflow evidence", x => {
    x.runs.total_count = 2;
  }],
  ["Incomplete check evidence", x => {
    x.checks.total_count = 3;
  }],
  ["Unexpected workflow ID", x => {
    x.runs.workflow_runs[0].workflow_id = 999;
  }],
  ["Unexpected workflow path", x => {
    x.runs.workflow_runs[0].path = "other.yml";
  }],
  ["Unexpected workflow event", x => {
    x.runs.workflow_runs[0].event = "push";
  }],
  ["Wrong workflow revision", x => {
    x.runs.workflow_runs[0].head_sha = "b".repeat(40);
  }],
  ["Wrong workflow branch", x => {
    x.runs.workflow_runs[0].head_branch = "main";
  }],
  ["Duplicate workflows", x => {
    x.runs.workflow_runs.push(
      { ...x.runs.workflow_runs[0] }
    );
    x.runs.total_count = 2;
  }],
  ["Untrusted GitHub app", x => {
    x.checks.check_runs[0].app.id = 999;
  }],
  ["Untrusted SonarCloud app", x => {
    x.checks.check_runs[1].app.id = 999;
  }],
  ["Wrong build run URL", x => {
    x.checks.check_runs[0].details_url =
      "https://example.com/build";
  }],
  ["Malformed SonarCloud URL", x => {
    x.checks.check_runs[1].details_url = "invalid";
  }],
  ["Wrong SonarCloud domain", x => {
    x.checks.check_runs[1].details_url =
      "https://example.com/dashboard?id=test-project&pullRequest=42";
  }],
  ["Wrong SonarCloud project", x => {
    x.checks.check_runs[1].details_url =
      "https://sonarcloud.io/dashboard?id=other&pullRequest=42";
  }],
  ["Wrong SonarCloud PR", x => {
    x.checks.check_runs[1].details_url =
      "https://sonarcloud.io/dashboard?id=test-project&pullRequest=43";
  }],
  ["Missing analysis", x => {
    x.analysis = null;
  }],
  ["Wrong analysis revision", x => {
    x.analysis!.revision = "b".repeat(40);
  }],
  ["Wrong analysis branch", x => {
    x.analysis!.branch = "repair/other";
  }],
  ["Wrong analysis target", x => {
    x.analysis!.target = "develop";
  }],
  ["Invalid analysis timestamp", x => {
    x.analysis!.analysisDate = "invalid";
  }],
  ["Outdated analysis", x => {
    x.analysis!.analysisDate =
      "2026-12-18T09:00:00Z";
  }],
  ["Inconsistent completion time", x => {
    x.checks.check_runs[0].completed_at =
      "2026-12-18T10:00:00Z";
  }],
  ["Pending workflow", x => {
    x.runs.workflow_runs[0].status = "in_progress";
  }],
  ["Failed workflow", x => {
    x.runs.workflow_runs[0].conclusion = "failure";
  }],
  ["Failed build", x => {
    x.checks.check_runs[0].conclusion = "failure";
  }],
  ["Failed SonarCloud check", x => {
    x.checks.check_runs[1].conclusion = "failure";
  }],
  ["Failed quality gate", x => {
    x.analysis!.qualityGate = "ERROR";
  }]
];

for (const [name, modify] of cases) {
  test(`Trusted evidence rejects: ${name}`, () => {
    const input = fixture();
    modify(input);

    const result = validateTrustedEvidence(input);

    assert.equal(result.trusted, false);
    assert.equal(result.mergeAllowed, false);
  });
}
