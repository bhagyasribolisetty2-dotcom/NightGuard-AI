import test from "node:test";
import assert from "node:assert/strict";
import { SonarQubeClient } from "../src/integrations/sonarqube.js";

const revision = "a".repeat(40);

function fixture() {
  return {
    key: "42",
    branch: "repair/test",
    base: "main",
    target: "main",
    url: "https://github.com/test-owner/test-repo/pull/42",
    analysisDate: "2026-12-18T10:01:00Z",
    commit: { sha: revision },
    status: { qualityGateStatus: "OK" }
  };
}

const scenarios = [
  "success",
  "missing",
  "duplicate",
  "invalid-revision",
  "invalid-date",
  "missing-commit",
  "missing-status",
  "invalid-status",
  "invalid-pr",
  "api-error"
] as const;

for (const scenario of scenarios) {
  test(`SonarQube PR analysis: ${scenario}`, async (t) => {
    const previousEnv = { ...process.env };

    t.after(() => {
      for (const key of Object.keys(process.env)) {
        if (!(key in previousEnv)) delete process.env[key];
      }
      Object.assign(process.env, previousEnv);
    });

    process.env.SONAR_TOKEN = "mock-token";
    process.env.SONAR_PROJECT_KEY = "test-project";
    process.env.SONAR_ORGANIZATION = "test-org";

    const pr = fixture();

    if (scenario === "invalid-revision")
      pr.commit.sha = "invalid";

    if (scenario === "invalid-date")
      pr.analysisDate = "invalid";

    if (scenario === "invalid-status")
      pr.status.qualityGateStatus = "UNKNOWN";

    if (scenario === "missing-commit")
      Reflect.deleteProperty(pr, "commit");

    if (scenario === "missing-status")
      Reflect.deleteProperty(pr, "status");

    t.mock.method(globalThis, "fetch", async (input: URL) => {
      const url = new URL(input);

      assert.equal(url.origin, "https://sonarcloud.io");
      assert.equal(url.pathname, "/api/project_pull_requests/list");
      assert.equal(url.searchParams.get("project"), "test-project");

      if (scenario === "api-error") {
        return new Response("", { status: 503 });
      }

      return Response.json({
        pullRequests: scenario === "missing"
          ? []
          : scenario === "duplicate"
            ? [pr, pr]
            : [pr]
      });
    });

    const sonar = new SonarQubeClient();

    if (scenario === "success") {
      const result = await sonar.getPullRequestAnalysis(42);

      assert.equal(result?.revision, revision);
      assert.equal(result?.qualityGate, "OK");
      assert.equal(result?.pullRequest, 42);
    } else if (scenario === "missing") {
      assert.equal(await sonar.getPullRequestAnalysis(42), null);
    } else if (scenario === "invalid-pr") {
      await assert.rejects(
        sonar.getPullRequestAnalysis(0),
        /Invalid SonarQube PR number/
      );
    } else if (scenario === "duplicate") {
      await assert.rejects(
        sonar.getPullRequestAnalysis(42),
        /Ambiguous SonarQube PR analysis/
      );
    } else if (scenario === "api-error") {
      await assert.rejects(
        sonar.getPullRequestAnalysis(42),
        /SonarQube API error: 503/
      );
    } else {
      await assert.rejects(
        sonar.getPullRequestAnalysis(42),
        /Invalid SonarQube PR analysis/
      );
    }
  });
}
