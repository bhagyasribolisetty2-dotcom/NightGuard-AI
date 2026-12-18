import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const project = process.cwd();

function fixture() {
  const root = mkdtempSync(
    join(tmpdir(), "nightguard-runner-")
  );

  mkdirSync(join(root, "reports"));

  return {
    root,
    cleanup: () => rmSync(root, {
      recursive: true,
      force: true
    })
  };
}

function run(root: string, script: string, args: string[] = []) {
  const env = { ...process.env };
  delete env.SONAR_TOKEN;

  return spawnSync(
    process.execPath,
    [
      "--import",
      resolve(project, "node_modules/tsx/dist/loader.mjs"),
      resolve(project, script),
      ...args
    ],
    {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 30000
    }
  );
}

for (const [script, message] of [
  ["surgeon-runner", "No Scout report found"],
  ["guardian-runner", "No Surgeon report found"],
  ["reporter-runner", "No scout report found"]
]) {
  test(`${script} rejects missing evidence`, (t) => {
    const f = fixture();
    t.after(f.cleanup);

    const result = run(f.root, `src/${script}.ts`);

    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(message));
  });
}

test("Scout rejects conflicting arguments", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(
    f.root,
    "src/scout-runner.ts",
    ["--pr", "1", "--branch", "main"]
  );

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Choose either --pr or --branch/
  );
});

test("Scout rejects invalid pull request numbers", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(
    f.root,
    "src/scout-runner.ts",
    ["--pr", "0"]
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid pull request number/);
});

test("Scout rejects empty branch names", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(
    f.root,
    "src/scout-runner.ts",
    ["--branch", " "]
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Branch name cannot be empty/);
});

test("Surgeon rejects unavailable repair tasks", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  writeFileSync(
    join(f.root, "reports/scout-test.json"),
    JSON.stringify({ repairTasks: [] })
  );

  const result = run(f.root, "src/surgeon-runner.ts");

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Expected repair task not found/
  );
});

test("Reporter runner generates a morning report", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const diff = "controlled diff";

  const scout = {
    totalIssues: 1,
    qualityGate: "ERROR",
    repairTasks: [{ id: "task-1" }]
  };

  const surgeon = {
    taskId: "task-1",
    branch: "repair/test",
    file: "src/demo.ts",
    status: "repaired_pending_verification",
    summary: "Controlled repair",
    sessionId: "mock-session",
    startedAt: "2026-12-18T10:00:00Z",
    completedAt: "2026-12-18T10:00:10Z",
    estimatedCostMicros: 1000,
    diff,
    tools: {
      calls: 1,
      successes: 1,
      errors: 0,
      denials: 0
    }
  };

  const guardian = {
    taskId: surgeon.taskId,
    branch: surgeon.branch,
    file: surgeon.file,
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
  };

  for (const [name, data] of Object.entries({
    scout,
    surgeon,
    guardian
  })) {
    writeFileSync(
      join(f.root, `reports/${name}-test.json`),
      JSON.stringify(data)
    );
  }

  const result = run(f.root, "src/reporter-runner.ts");

  assert.equal(
    result.status,
    0,
    result.stdout + result.stderr
  );

  const filename = readdirSync(join(f.root, "reports"))
    .find(name => name.startsWith("morning-"));

  assert.ok(filename);

  const report = JSON.parse(
    readFileSync(
      join(f.root, "reports", filename),
      "utf8"
    )
  );

  assert.equal(report.overview.locallyVerified, 1);
  assert.equal(report.safety.mergeAllowed, false);
});
