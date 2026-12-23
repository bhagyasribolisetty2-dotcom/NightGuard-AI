
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  realpathSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runScout } from "../src/agents/scout.js";
import { runSurgeon } from "../src/agents/surgeon.js";
import { runGuardian } from "../src/agents/guardian.js";
import { runReporter } from "../src/agents/reporter.js";
import { TirionClient } from "../src/integrations/tirion.js";
import type { TirionResult } from "../src/integrations/tirion.js";

// SCOUT TESTS

for (const status of ["OK", "ERROR", "NONE"]) {
  test(`Scout handles ${status} quality gate`, async (t) => {
    const previousEnv = { ...process.env };

    t.after(() => {
      process.env = previousEnv;
    });

    process.env.SONAR_TOKEN = "test-token";
    process.env.SONAR_PROJECT_KEY = "test-project";
    process.env.SONAR_ORGANIZATION = "test-org";
    process.env.SONAR_HOST_URL = "https://sonarcloud.io";

    t.mock.method(globalThis, "fetch", async (url: URL) => {
      if (url.pathname === "/api/issues/search") {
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
          status,
          conditions: status === "ERROR"
            ? [{
                status: "ERROR",
                metricKey: "new_coverage",
                comparator: "LT",
                errorThreshold: "80",
                actualValue: "20"
              }]
            : []
        }
      });
    });

    const report = await runScout();

    assert.equal(report.qualityGate, status);
    assert.equal(report.totalIssues, 0);
    assert.equal(report.analysisAvailable, status !== "NONE");
    assert.equal(
      report.repairTasks.length,
      status === "ERROR" ? 1 : 0
    );
  });
}

// TEMPORARY GIT REPOSITORY

function fixture() {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "nightguard-test-"))
  );

  const git = (...args: string[]) =>
    execFileSync("/usr/bin/git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });

  mkdirSync(join(root, "src"));

  writeFileSync(
    join(root, "src/demo.ts"),
    "export const value = 1;\n"
  );

  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "nightguard-fixture",
      version: "1.0.0",
      scripts: {
        typecheck:
          "node -e \"require('fs').writeFileSync('guardian-script-executed.txt','executed')\"",
        test:
          "node -e \"require('fs').writeFileSync('guardian-script-executed.txt','executed')\""
      }
    })
  );

  writeFileSync(
    join(root, "package-lock.json"),
    JSON.stringify({
      name: "nightguard-fixture",
      version: "1.0.0",
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": {
          name: "nightguard-fixture",
          version: "1.0.0"
        }
      }
    })
  );

  git("init", "-b", "repair/test");
  git("config", "user.name", "NightGuard Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("add", ".");
  git("commit", "-m", "Test fixture");

  return {
    root,
    git,
    cleanup: () =>
      rmSync(root, {
        recursive: true,
        force: true
      })
  };
}

const task = {
  id: "test-issue",
  category: "code",
  rule: "typescript:S7737",
  file: "src/demo.ts",
  line: 1
};

function mockTirionResult(): TirionResult {
  return {
    schema_version: 1,
    session_id: "mock-session",
    outcome: { status: "completed" },
    exit_code: 0,
    exit_classification: "success",
    final_text: "Controlled test repair",
    tools: {
      calls: 1,
      successes: 1,
      errors: 0,
      denials: 0
    },
    permissions: {
      mode: "fail-on-ask",
      auto_approved: 0,
      denied: 0
    },
    sandbox_degraded: false,
    approval_bypass: false,
    usage: {
      turn: { estimated_usd_micros: 1000 }
    }
  };
}

// SURGEON TESTS

test("Surgeon rejects non-repair branches", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  f.git("checkout", "-b", "main");

  await assert.rejects(
    runSurgeon(f.root, task),
    /requires a repair branch/
  );
});

test("Surgeon rejects dirty workspaces", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  writeFileSync(join(f.root, "unexpected.txt"), "dirty");

  await assert.rejects(
    runSurgeon(f.root, task),
    /workspace must be clean/
  );
});

test("Surgeon rejects unsupported rules", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  await assert.rejects(
    runSurgeon(f.root, {
      ...task,
      rule: "unsupported"
    }),
    /Unsupported repair task/
  );
});

test("Surgeon rejects unsafe file paths", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  await assert.rejects(
    runSurgeon(f.root, {
      ...task,
      file: "../outside.ts"
    }),
    /Unsupported repair task/
  );
});

test("Surgeon accepts a restricted repair", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  t.mock.method(
    TirionClient.prototype,
    "repair",
    async (workspace: string, prompt: string) => {
      assert.equal(workspace, f.root);
      assert.match(prompt, /Modify only src\/demo.ts/);

      writeFileSync(
        join(workspace, task.file),
        "export const value = 2;\n"
      );

      return mockTirionResult();
    }
  );

  const report = await runSurgeon(f.root, task);

  assert.equal(
    report.status,
    "repaired_pending_verification"
  );

  assert.equal(report.tools.denials, 0);
  assert.equal(report.taskId, task.id);
  assert.match(report.diff, /value = 2/);
});

test("Surgeon rejects unauthorized extra edits", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  t.mock.method(
    TirionClient.prototype,
    "repair",
    async () => {
      writeFileSync(
        join(f.root, task.file),
        "export const value = 2;\n"
      );

      writeFileSync(
        join(f.root, "unexpected.txt"),
        "unauthorized"
      );

      return mockTirionResult();
    }
  );

  await assert.rejects(
    runSurgeon(f.root, task),
    /Unexpected changes or no repair/
  );
});

test("Surgeon rejects repairs with no changes", async (t) => {
  const f = fixture();
  t.after(f.cleanup);

  t.mock.method(
    TirionClient.prototype,
    "repair",
    async () => mockTirionResult()
  );

  await assert.rejects(
    runSurgeon(f.root, task),
    /Unexpected changes or no repair/
  );
});

// GUARDIAN TESTS

function repairFixture() {
  const f = fixture();

  writeFileSync(
    join(f.root, task.file),
    "export const value = 2;\n"
  );

  return {
    ...f,
    repair: {
      status: "repaired_pending_verification",
      taskId: task.id,
      branch: "repair/test",
      workspace: f.root,
      file: task.file,
      diff: f.git("diff", "--", task.file)
    }
  };
}

test("Guardian rejects ineligible repairs", async (t) => {
  const f = repairFixture();
  t.after(f.cleanup);

  await assert.rejects(
    runGuardian({
      ...f.repair,
      status: "failed"
    }),
    /not eligible/
  );
});

test("Guardian rejects mismatched branches", async (t) => {
  const f = repairFixture();
  t.after(f.cleanup);

  await assert.rejects(
    runGuardian({
      ...f.repair,
      branch: "repair/other"
    }),
    /Invalid repair branch/
  );
});

test("Guardian rejects altered repair evidence", async (t) => {
  const f = repairFixture();
  t.after(f.cleanup);

  await assert.rejects(
    runGuardian({
      ...f.repair,
      diff: "incorrect diff"
    }),
    /Repair diff does not match evidence/
  );
});

test("Guardian rejects extra workspace changes", async (t) => {
  const f = repairFixture();
  t.after(f.cleanup);

  writeFileSync(
    join(f.root, "unexpected.txt"),
    "unauthorized"
  );

  await assert.rejects(
    runGuardian(f.repair),
    /Unexpected workspace changes/
  );
});


test("Guardian verifies repair integrity without executing repository scripts", async (t) => {
  const f = repairFixture();
  t.after(f.cleanup);

  const sentinel = join(
    f.root,
    "guardian-script-executed.txt"
  );

  const report = await runGuardian(f.repair);

  assert.equal(report.status, "verification_pending");
  assert.equal(report.integrityStatus, "integrity_verified");

  assert.equal(report.integrityChecks.length, 4);
  assert.ok(
    report.integrityChecks.every(check => check.passed)
  );

  assert.equal(report.checks.length, 3);
  assert.ok(
    report.checks.every(check => !check.passed)
  );

  assert.ok(
    report.checks.every(check =>
      check.output.includes("Not run")
    )
  );

  assert.equal(report.mergeAllowed, false);
  assert.equal(report.humanApproval, "pending");
  assert.equal(report.sonarVerification, "pending");

  const sentinelExists = await import("node:fs/promises")
    .then(({ access }) =>
      access(sentinel)
        .then(() => true)
        .catch(() => false)
    );

  assert.equal(sentinelExists, false);
});

// REPORTER TESTS

function evidence() {
  const diff = "controlled repair diff";

  return {
    scout: {
      totalIssues: 1,
      qualityGate: "ERROR",
      repairTasks: [task]
    },

    surgeon: {
      taskId: task.id,
      branch: "repair/test",
      file: task.file,
      status: "repaired_pending_verification",
      summary: "Test repair",
      sessionId: "test-session",
      startedAt: "2026-12-18T10:00:00Z",
      completedAt: "2026-12-18T10:00:10Z",
      estimatedCostMicros: 1000 as number | null,
      diff,
      tools: {
        calls: 1,
        successes: 1,
        errors: 0,
        denials: 0
      }
    },

    guardian: {
      taskId: task.id,
      branch: "repair/test",
      file: task.file,
      status: "local_verification_passed",
      diffSha256: createHash("sha256")
        .update(diff)
        .digest("hex"),
      checks: [
        { name: "Install", passed: true },
        { name: "Typecheck", passed: true },
        { name: "Tests", passed: true }
      ],
      sonarVerification: "pending",
      humanApproval: "pending",
      mergeAllowed: false
    }
  };
}

test("Reporter generates a verified morning report", () => {
  const e = evidence();

  const report = runReporter(
    e.scout,
    e.surgeon,
    e.guardian
  );

  assert.equal(report.status, "awaiting_remote_verification");
  assert.equal(report.overview.locallyVerified, 1);
  assert.equal(report.overview.mergedRepairs, 0);
  assert.equal(report.safety.mergeAllowed, false);
  assert.equal(report.repair.durationSeconds, 10);
  assert.equal(report.cost.estimatedTirionUsd, 0.001);
});

test("Reporter rejects mismatched task evidence", () => {
  const e = evidence();
  e.guardian.taskId = "different-task";

  assert.throws(
    () => runReporter(e.scout, e.surgeon, e.guardian),
    /Repair evidence does not match/
  );
});

test("Reporter rejects mismatched diff hashes", () => {
  const e = evidence();
  e.guardian.diffSha256 = "invalid";

  assert.throws(
    () => runReporter(e.scout, e.surgeon, e.guardian),
    /Repair integrity mismatch/
  );
});

test("Reporter rejects denied tool calls", () => {
  const e = evidence();
  e.surgeon.tools.denials = 1;

  assert.throws(
    () => runReporter(e.scout, e.surgeon, e.guardian),
    /unresolved safety concerns/
  );
});

test("Reporter flags failed verification", () => {
  const e = evidence();
  e.guardian.checks[2].passed = false;

  const report = runReporter(
    e.scout,
    e.surgeon,
    e.guardian
  );

  assert.equal(report.status, "review_required");
  assert.equal(report.overview.locallyVerified, 0);
  assert.equal(report.safety.mergeAllowed, false);
});

test("Reporter handles unavailable cost estimates", () => {
  const e = evidence();
  e.surgeon.estimatedCostMicros = null;

  const report = runReporter(
    e.scout,
    e.surgeon,
    e.guardian
  );

  assert.equal(report.cost.estimatedTirionUsd, null);
});
