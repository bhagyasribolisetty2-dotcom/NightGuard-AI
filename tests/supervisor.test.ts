import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { scaffoldTools } from "../tools.js";
import { scaffoldSkills } from "../skills.js";
import { createNightGuardTools } from "../src/supervisor-tools.js";

const project = process.cwd();

function fixture() {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "nightguard-supervisor-"))
  );

  return {
    root,
    cleanup: () => rmSync(root, {
      recursive: true,
      force: true
    })
  };
}

function run(
  root: string,
  script: string,
  variables: Record<string, string> = {},
  args: string[] = []
) {
  const env = { ...process.env };

  delete env.NIGHTGUARD_RESUME_ID;
  delete env.NIGHTGUARD_REPAIR_WORKSPACE;
  delete env.NIGHTGUARD_CRASH_ID;
  delete env.NIGHTGUARD_SIMULATE_CRASH;
  delete env.OMEGA_ALLOW_SCAFFOLD_TOOLS;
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
      env: { ...env, ...variables },
      encoding: "utf8",
      timeout: 30000
    }
  );
}

function output(result: ReturnType<typeof run>) {
  return result.stdout + result.stderr;
}

function createRepo(root: string) {
  const git = (...args: string[]) =>
    execFileSync("/usr/bin/git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });

  git("init", "-b", "repair/test");
  git("config", "user.name", "NightGuard Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");

  writeFileSync(join(root, "demo.txt"), "original");
  git("add", ".");
  git("commit", "-m", "Test fixture");

  return git;
}

test("Supervisor registers five agent tools", () => {
  const tools = createNightGuardTools("/tmp/test");

  assert.equal(tools.length, 5);

  assert.deepEqual(
    tools.map(tool => tool.name),
    [
      "nightguard_surgeon",
      "nightguard_guardian",
      "nightguard_publisher",
      "nightguard_remote_guardian",
      "nightguard_reporter"
    ]
  );
});

test("Supervisor rejects invalid recovery IDs", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(f.root, "src/supervisor.ts", {
    NIGHTGUARD_RESUME_ID: "../invalid"
  });

  assert.equal(result.status, 1);
  assert.match(output(result), /Invalid NightGuard run ID/);
});

test("Supervisor requires a repair workspace", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(f.root, "src/supervisor.ts");

  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /Missing NIGHTGUARD_REPAIR_WORKSPACE/
  );
});

test("Supervisor rejects normal branches", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const workspace = join(f.root, "repo");
  mkdirSync(workspace);

  const git = createRepo(workspace);
  git("checkout", "-b", "main");

  const result = run(f.root, "src/supervisor.ts", {
    NIGHTGUARD_REPAIR_WORKSPACE: workspace
  });

  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /A dedicated repair branch is required/
  );
});

test("Supervisor rejects dirty workspaces", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const workspace = join(f.root, "repo");
  mkdirSync(workspace);
  createRepo(workspace);

  writeFileSync(join(workspace, "demo.txt"), "modified");

  const result = run(f.root, "src/supervisor.ts", {
    NIGHTGUARD_REPAIR_WORKSPACE: workspace
  });

  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /Repair workspace must be clean/
  );
});

test("Supervisor requires a recovery manifest", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const workspace = join(f.root, "repo");
  mkdirSync(workspace);
  createRepo(workspace);

  const result = run(f.root, "src/supervisor.ts", {
    NIGHTGUARD_REPAIR_WORKSPACE: workspace,
    NIGHTGUARD_RESUME_ID:
      "nightguard-11111111-1111-1111-1111-111111111111"
  });

  assert.equal(result.status, 1);
  assert.match(output(result), /Recovery manifest not found/);
});

test("Supervisor rejects changed recovery identity", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const workspace = join(f.root, "repo");
  mkdirSync(workspace);
  const git = createRepo(workspace);

  const runId =
    "nightguard-22222222-2222-2222-2222-222222222222";

  const directory = join(f.root, ".omega/nightguard");

  mkdirSync(directory, { recursive: true });

  writeFileSync(
    join(directory, `${runId}-manifest.json`),
    JSON.stringify({
      runId,
      workflowVersion: "v2",
      publishingEnabled: false,
      githubRepository: process.env.NIGHTGUARD_GITHUB_REPO ?? "",
      workspace,
      branch: "repair/incorrect",
      baseCommit: git("rev-parse", "HEAD").trim()
    })
  );

  const result = run(f.root, "src/supervisor.ts", {
    NIGHTGUARD_REPAIR_WORKSPACE: workspace,
    NIGHTGUARD_RESUME_ID: runId
  });

  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /Recovery identity mismatch: branch/
  );
});

test("Omega executes controlled checkpoint workflow", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = run(
    f.root,
    "src/crash-recovery-test.ts",
    {
      NIGHTGUARD_CRASH_ID: "crash-automated-test",
      NIGHTGUARD_SIMULATE_CRASH: "0"
    }
  );

  assert.equal(result.status, 0, output(result));

  assert.match(
    output(result),
    /CRASH RECOVERY PASSED/
  );

  const audit = readFileSync(
    join(
      f.root,
      ".omega/crash-tests/crash-automated-test/audit.log"
    ),
    "utf8"
  );

  assert.equal(
    audit.match(/SCOUT_EXECUTED/g)?.length,
    1
  );

  assert.equal(
    audit.match(/REPORTER_COMPLETED/g)?.length,
    1
  );

  const repeat = run(
    f.root,
    "src/crash-recovery-test.ts",
    {
      NIGHTGUARD_CRASH_ID: "crash-automated-test"
    }
  );

  assert.equal(repeat.status, 1);
  assert.match(
    output(repeat),
    /already completed/
  );
});

test("Scaffold declares six unique tools", () => {
  assert.equal(scaffoldTools.length, 6);

  assert.equal(
    new Set(scaffoldTools.map(tool => tool.name)).size,
    6
  );
});

test("Scaffold declares three skills", () => {
  assert.equal(scaffoldSkills.length, 3);
});

test("Scaffold release guard detects placeholders", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  writeFileSync(
    join(f.root, "tools.ts"),
    "const replaceBeforeProduction = { replaceBeforeProduction: true };"
  );

  const result = run(f.root, "scripts/check-scaffold.ts");

  assert.equal(result.status, 1);
  assert.match(output(result), /stubs are still present/);
});

test("Scaffold release guard accepts clean files", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  writeFileSync(
    join(f.root, "tools.ts"),
    "export const implemented = true;"
  );

  const result = run(f.root, "scripts/check-scaffold.ts");

  assert.equal(result.status, 0);
  assert.match(output(result), /No blocking scaffold/);
});
