import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  chmodSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

import {
  TirionClient,
  parseTirionResult
} from "../src/integrations/tirion.js";

const project = process.cwd();

function fixture() {
  const root = mkdtempSync(
    join(tmpdir(), "nightguard-integration-")
  );

  const bin = join(root, "bin");

  mkdirSync(bin);

  const executable = join(bin, "tirion");

  copyFileSync(
    resolve(project, "tests/fixtures/mock-tirion.cjs"),
    executable
  );

  chmodSync(executable, 0o700);

  return {
    root,
    bin,
    cleanup: () => rmSync(root, {
      recursive: true,
      force: true
    })
  };
}

test("Tirion executes restricted ask and build modes", async (t) => {
  const f = fixture();

  const original = { ...process.env };

  t.after(() => {
    process.env = original;
    f.cleanup();
  });

  process.env.PATH =
    f.bin + ":" + original.PATH;

  process.env.SONAR_TOKEN = "dummy-secret";

  const client = new TirionClient();

  const ask = await client.ask(
    f.root,
    "Controlled ask test"
  );

  assert.equal(ask.exit_code, 0);
  assert.equal(ask.tools.calls, 0);
  assert.equal(ask.sandbox_degraded, false);

  const repair = await client.repair(
    f.root,
    "Controlled repair test"
  );

  assert.equal(repair.exit_code, 0);
  assert.equal(repair.approval_bypass, false);
  assert.equal(repair.permissions.auto_approved, 0);
});

test("Tirion rejects invalid response schema", () => {
  assert.throws(
    () => parseTirionResult("{}"),
    /Invalid Tirion response/
  );
});

test("Tirion rejects failed execution", () => {
  assert.throws(
    () => parseTirionResult(JSON.stringify({
      schema_version: 1,
      session_id: "failed-session",
      final_text: "Failed",
      exit_code: 1,
      outcome: { status: "failed" },
      exit_classification: "failure"
    })),
    /Tirion execution failed/
  );
});

test("Tirion runner validates controlled connection", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const result = spawnSync(
    process.execPath,
    [
      "--import",
      resolve(project, "node_modules/tsx/dist/loader.mjs"),
      resolve(project, "src/tirion-runner.ts")
    ],
    {
      cwd: f.root,
      env: {
        ...process.env,
        HOME: f.root,
        PATH: f.bin + ":" + process.env.PATH
      },
      encoding: "utf8",
      timeout: 30000
    }
  );

  assert.equal(
    result.status,
    0,
    result.stdout + result.stderr
  );

  assert.match(
    result.stdout,
    /Backend connection verified/
  );
});

test("Omega quickstart executes the echo agent", (t) => {
  const f = fixture();
  t.after(f.cleanup);

  const testHome = join(f.root, "home");
  mkdirSync(testHome);

  const result = spawnSync(
    process.execPath,
    [
      "--import",
      resolve(project, "node_modules/tsx/dist/loader.mjs"),
      resolve(project, "quickstart.ts")
    ],
    {
      cwd: f.root,
      env: {
        ...process.env,
        HOME: testHome
      },
      encoding: "utf8",
      timeout: 30000
    }
  );

  assert.equal(
    result.status,
    0,
    result.stdout + result.stderr
  );

  assert.match(
    result.stdout,
    /hello from nightguard-supervisor/
  );
});
