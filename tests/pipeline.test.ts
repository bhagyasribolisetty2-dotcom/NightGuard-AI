import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  realpathSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const project = process.cwd();

test("Supervisor completes the full controlled repair pipeline", (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "nightguard-pipeline-"))
  );

  t.after(() => rmSync(root, {
    recursive: true,
    force: true
  }));

  const workspace = join(root, "repo");
  const bin = join(root, "bin");
  const home = join(root, "home");

  mkdirSync(join(workspace, "src"), { recursive: true });
  mkdirSync(bin);
  mkdirSync(home);

  const git = (...args: string[]) =>
    execFileSync("/usr/bin/git", args, {
      cwd: workspace,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });

  writeFileSync(
    join(workspace, "src/demo.ts"),
    "export function demo(x = { value: 1 }) { return x.value; }\n"
  );

  writeFileSync(
    join(workspace, "package.json"),
    JSON.stringify({
      name: "pipeline-fixture",
      version: "1.0.0",
      scripts: {
        typecheck: "node --check src/demo.ts",
        test: "node --input-type=module -e \"import assert from 'node:assert/strict'; import { demo } from './src/demo.ts'; assert.equal(demo(), 1); assert.equal(demo({value: 2}), 2);\""
      }
    })
  );

  writeFileSync(
    join(workspace, "package-lock.json"),
    JSON.stringify({
      name: "pipeline-fixture",
      version: "1.0.0",
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": {
          name: "pipeline-fixture",
          version: "1.0.0"
        }
      }
    })
  );

  git("init", "-b", "repair/pipeline-test");
  git("config", "user.name", "Pipeline Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("add", ".");
  git("commit", "-m", "Controlled test fixture");

  const originalHead = git("rev-parse", "HEAD");

  const mockTirion = join(bin, "tirion");

  writeFileSync(mockTirion, `#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");

assert.equal(process.env.SONAR_TOKEN, undefined);
assert.ok(process.argv.includes("required"));
assert.ok(process.argv.includes("fail-on-ask"));

fs.writeFileSync(
  "src/demo.ts",
  "const DEFAULT = { value: 1 };\\nexport function demo(x = DEFAULT) { return x.value; }\\n"
);

console.log(JSON.stringify({
  schema_version: 1,
  session_id: "pipeline-test-session",
  outcome: { status: "completed" },
  exit_code: 0,
  exit_classification: "success",
  final_text: "Extracted default parameter constant",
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
  approval_bypass: false
}));
`, { mode: 0o700 });

  const preload = join(root, "mock-sonar.mjs");

  writeFileSync(preload, `
import assert from "node:assert/strict";

globalThis.fetch = async (input) => {
  const url = new URL(input);

  assert.equal(url.hostname, "sonarcloud.io");

  if (url.pathname === "/api/issues/search") {
    return Response.json({
      total: 1,
      paging: {
        pageIndex: 1,
        pageSize: 100,
        total: 1
      },
      issues: [{
        key: "pipeline-issue",
        rule: "typescript:S7737",
        component: "test-project:src/demo.ts",
        project: "test-project",
        line: 1,
        message: "Avoid object literal default parameters",
        severity: "MAJOR",
        type: "CODE_SMELL",
        status: "OPEN",
        impacts: [{
          softwareQuality: "MAINTAINABILITY",
          severity: "MEDIUM"
        }]
      }]
    });
  }

  if (url.pathname === "/api/qualitygates/project_status") {
    return Response.json({
      projectStatus: {
        status: "OK",
        conditions: []
      }
    });
  }

  throw new Error("Unexpected external request: " + url);
};
`);

  const env = {
    ...process.env,
    HOME: home,
    PATH: bin + ":" + process.env.PATH,
    SONAR_TOKEN: "controlled-test-token",
    SONAR_PROJECT_KEY: "test-project",
    SONAR_ORGANIZATION: "test-org",
    SONAR_HOST_URL: "https://sonarcloud.io",
    NIGHTGUARD_REPAIR_WORKSPACE: workspace
  };

  delete (env as NodeJS.ProcessEnv).NIGHTGUARD_RESUME_ID;

  const result = spawnSync(
    process.execPath,
    [
      "--import", preload,
      "--import",
      resolve(project, "node_modules/tsx/dist/loader.mjs"),
      resolve(project, "src/supervisor.ts")
    ],
    {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 90000
    }
  );

  const output = result.stdout + result.stderr;

  assert.equal(result.status, 0, output);

  assert.match(output, /Activating Scout/);
  assert.match(output, /Activating Surgeon/);
  assert.match(output, /Activating Guardian/);
  assert.match(output, /Activating Reporter/);
  assert.match(output, /Status: succeeded/);

  const reports = readdirSync(join(root, "reports"));
  const filename = reports.find(
    name => name.startsWith("nightguard-")
      && name.endsWith(".json")
  );

  assert.ok(filename);

  const report = JSON.parse(
    readFileSync(join(root, "reports", filename), "utf8")
  );

  assert.equal(report.status, "succeeded");

  for (const node of [
    "scout", "surgeon", "guardian", "reporter"
  ]) {
    assert.ok(
      report.steps.some(
        (step: { nodeId: string; status: string }) =>
          step.nodeId === node &&
          step.status === "succeeded"
      )
    );
  }

  assert.ok(report.checkpoints.length >= 4);

  assert.equal(git("rev-parse", "HEAD"), originalHead);

  assert.equal(
    git("status", "--porcelain").trim(),
    "M src/demo.ts"
  );

  assert.match(
    readFileSync(join(workspace, "src/demo.ts"), "utf8"),
    /const DEFAULT/
  );
});
