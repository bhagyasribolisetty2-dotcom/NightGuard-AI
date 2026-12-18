import test from "node:test";
import assert from "node:assert/strict";
import { GitHubClient } from "../src/integrations/github.js";
import { SonarQubeClient } from "../src/integrations/sonarqube.js";
import { runRemoteGuardian } from "../src/agents/remote-guardian.js";

const identity = {
  repository: "test-owner/test-repo",
  pullRequest: 42,
  branch: "repair/test",
  commit: "a".repeat(40),
  baseCommit: "b".repeat(40)
};

const project = "test-project";

const scenarios = [
  ["success", "trusted_checks_passed"],
  ["unauthorized", "verification_blocked"],
  ["invalid-branch", "verification_blocked"],
  ["invalid-commit", "verification_blocked"],
  ["invalid-base", "verification_blocked"],
  ["same-commit", "verification_blocked"],
  ["invalid-pr", "verification_blocked"],
  ["missing-project", "verification_blocked"],
  ["wrong-pr", "verification_blocked"],
  ["closed-pr", "verification_blocked"],
  ["non-draft", "verification_blocked"],
  ["cross-repo", "verification_blocked"],
  ["wrong-base-branch", "verification_blocked"],
  ["wrong-head-branch", "verification_blocked"],
  ["wrong-head", "verification_blocked"],
  ["wrong-main", "verification_blocked"],
  ["wrong-remote-branch", "verification_blocked"],
  ["missing-workflow", "verification_pending"],
  ["duplicate-workflow", "verification_blocked"],
  ["incomplete-workflow", "verification_blocked"],
  ["pending-workflow", "verification_pending"],
  ["failed-workflow", "remote_verification_failed"],
  ["failed-sonar", "remote_verification_failed"],
  ["missing-analysis", "verification_pending"],
  ["wrong-analysis-revision", "verification_blocked"],
  ["untrusted-check", "verification_blocked"],
  ["changed-revision", "verification_stale"],
  ["api-failure", "verification_blocked"]
] as const;

for (const [scenario, expected] of scenarios) {
  test(`Remote Guardian: ${scenario}`, async (t) => {
    const previousEnv = { ...process.env };

    t.after(() => {
      for (const key of Object.keys(process.env)) {
        if (!(key in previousEnv)) delete process.env[key];
      }
      Object.assign(process.env, previousEnv);
    });

    process.env.NIGHTGUARD_GITHUB_REPO = identity.repository;
    process.env.SONAR_PROJECT_KEY = project;
    process.env.SONAR_ORGANIZATION = "test-org";
    process.env.SONAR_TOKEN = "mock-token";

    const input = { ...identity };

    if (scenario === "unauthorized")
      input.repository = "other/repo";

    if (scenario === "invalid-branch")
      input.branch = "main";

    if (scenario === "invalid-commit")
      input.commit = "invalid";

    if (scenario === "invalid-base")
      input.baseCommit = "invalid";

    if (scenario === "same-commit")
      input.baseCommit = input.commit;

    if (scenario === "invalid-pr")
      input.pullRequest = 0;

    if (scenario === "missing-project")
      delete process.env.SONAR_PROJECT_KEY;

    let observations = 0;

    t.mock.method(
      GitHubClient.prototype,
      "getPullRequest",
      async () => {
        observations++;

        if (scenario === "api-failure")
          throw new Error("Controlled API failure");

        return {
          number: scenario === "wrong-pr" ? 43 : 42,
          url: `https://github.com/${identity.repository}/pull/42`,
          state: scenario === "closed-pr" ? "CLOSED" : "OPEN",
          isDraft: scenario !== "non-draft",
          isCrossRepository: scenario === "cross-repo",
          baseRefName: scenario === "wrong-base-branch"
            ? "develop" : "main",
          headRefName: scenario === "wrong-head-branch"
            ? "repair/other" : identity.branch,
          headRefOid:
            scenario === "wrong-head" ||
            (scenario === "changed-revision" && observations > 1)
              ? "c".repeat(40)
              : identity.commit
        };
      }
    );

    t.mock.method(
      GitHubClient.prototype,
      "getBranchRevision",
      async (branch: string) => {
        if (branch === "main") {
          return scenario === "wrong-main"
            ? "c".repeat(40)
            : identity.baseCommit;
        }

        return scenario === "wrong-remote-branch"
          ? "c".repeat(40)
          : identity.commit;
      }
    );

    t.mock.method(
      GitHubClient.prototype,
      "getVerificationRuns",
      async () => {
        const run = {
          id: 123,
          workflow_id: 458123611,
          event: "pull_request",
          status: scenario === "pending-workflow"
            ? "in_progress" : "completed",
          conclusion: scenario === "failed-workflow"
            ? "failure" : "success",
          head_sha: identity.commit,
          head_branch: identity.branch,
          path: ".github/workflows/build.yml",
          run_attempt: 1,
          created_at: "2026-12-18T10:00:00Z"
        };

        const runs = scenario === "missing-workflow"
          ? []
          : scenario === "duplicate-workflow"
            ? [run, { ...run }]
            : [run];

        return {
          total_count: scenario === "incomplete-workflow"
            ? 2 : runs.length,
          workflow_runs: runs
        };
      }
    );

    t.mock.method(
      GitHubClient.prototype,
      "getCommitChecks",
      async () => ({
        total_count: 2,
        check_runs: [
          {
            id: 456,
            name: "Build, Test and Analyze",
            status: "completed",
            conclusion: "success",
            head_sha: identity.commit,
            app: {
              id: scenario === "untrusted-check" ? 999 : 15368,
              slug: "github-actions"
            },
            details_url:
              `https://github.com/${identity.repository}/actions/runs/123/job/456`,
            completed_at: "2026-12-18T10:03:00Z"
          },
          {
            id: 789,
            name: "SonarCloud Code Analysis",
            status: "completed",
            conclusion: "success",
            head_sha: identity.commit,
            app: {
              id: 12526,
              slug: "sonarqubecloud"
            },
            details_url:
              `https://sonarcloud.io/dashboard?id=${project}&pullRequest=42`,
            completed_at: "2026-12-18T10:02:00Z"
          }
        ]
      })
    );

    t.mock.method(
      SonarQubeClient.prototype,
      "getPullRequestAnalysis",
      async () => {
        if (scenario === "missing-analysis") return null;

        return {
          pullRequest: 42,
          branch: identity.branch,
          base: "main",
          target: "main",
          url: `https://github.com/${identity.repository}/pull/42`,
          revision: scenario === "wrong-analysis-revision"
            ? "c".repeat(40) : identity.commit,
          qualityGate: scenario === "failed-sonar"
            ? "ERROR" : "OK",
          analysisDate: "2026-12-18T10:01:00Z"
        };
      }
    );

    const result = await runRemoteGuardian(input, process.cwd());

    assert.equal(result.status, expected);
    assert.equal(result.mergeAllowed, false);

    if (scenario === "success") {
      assert.equal(observations, 2);
      assert.equal(result.humanApproval, "not_requested");
    }
  });
}
