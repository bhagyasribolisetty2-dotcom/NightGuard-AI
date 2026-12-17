import { test } from "node:test";
import assert from "node:assert/strict";
import { SonarQubeClient } from "../src/integrations/sonarqube.js";

test("Scout retrieves issues and quality gate", async (t) => {
  const env = { ...process.env };

  process.env.SONAR_TOKEN = "test-token";
  process.env.SONAR_PROJECT_KEY = "test-project";
  process.env.SONAR_ORGANIZATION = "test-org";

  t.after(() => {
    process.env = env;
  });

  t.mock.method(globalThis, "fetch", async (input: URL) => {
    if (input.pathname === "/api/issues/search") {
      return Response.json({
        total: 1,
        paging: {
          pageIndex: 1,
          pageSize: 100,
          total: 1
        },
        issues: [{
          key: "issue-001",
          rule: "typescript:S1481",
          severity: "MAJOR",
          component: "test-project:src/demo.ts",
          project: "test-project",
          line: 10,
          message: "Remove unused variable",
          type: "CODE_SMELL",
          status: "OPEN"
        }]
      });
    }

    return Response.json({
      projectStatus: {
        status: "ERROR",
        conditions: []
      }
    });
  });

  const client = new SonarQubeClient();

  const issues = await client.getIssues();
  const gate = await client.getQualityGate();

  assert.equal(issues.length, 1);
  assert.equal(issues[0].key, "issue-001");
  assert.equal(gate.projectStatus.status, "ERROR");
});

test("Scout sends the correct analysis target", async (t) => {
  const env = { ...process.env };

  process.env.SONAR_TOKEN = "test-token";
  process.env.SONAR_PROJECT_KEY = "test-project";
  process.env.SONAR_ORGANIZATION = "test-org";

  t.after(() => {
    process.env = env;
  });

  const requests: URL[] = [];

  t.mock.method(globalThis, "fetch", async (input: URL) => {
    requests.push(new URL(input));

    if (input.pathname === "/api/issues/search") {
      return Response.json({
        total: 0,
        paging: {
          pageIndex: 1,
          pageSize: 100,
          total: 0
        },
        issues: []
      });
    }

    return Response.json({
      projectStatus: {
        status: "OK",
        conditions: []
      }
    });
  });

  const client = new SonarQubeClient();

  const pr = {
    kind: "pullRequest",
    id: "1"
  } as const;

  await client.getIssues(pr);
  await client.getQualityGate(pr);

  assert.equal(
    requests[0].searchParams.get("pullRequest"), "1"
  );

  assert.equal(
    requests[1].searchParams.get("pullRequest"), "1"
  );

  const branch = {
    kind: "branch",
    name: "main"
  } as const;

  await client.getIssues(branch);
  await client.getQualityGate(branch);

  assert.equal(
    requests[2].searchParams.get("branch"), "main"
  );

  assert.equal(
    requests[3].searchParams.get("branch"), "main"
  );
});
