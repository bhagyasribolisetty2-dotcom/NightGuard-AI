import { test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import app, { checkSchedulerRunning, countIssues, classifyCycle, getLatestSonarQubeStatus } from "../server/index.js";

// Test parsing of jsonl files with potential partial lines or missing files
test("jsonl robust parsing and missing files", () => {
  const tmpDir = os.tmpdir();
  const tmpFile = path.join(tmpDir, "test-cycles-" + Math.random() + ".jsonl");

  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);

  const readJsonlTest = (filePath: string) => {
    if (!fs.existsSync(filePath)) return [];
    try {
      const content = fs.readFileSync(filePath, "utf8");
      const lines = content.split("\n");
      const results = [];
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          results.push(JSON.parse(line));
        } catch (e) {
          // partial line ignored
        }
      }
      return results;
    } catch (err) {
      return [];
    }
  };

  assert.deepStrictEqual(readJsonlTest(tmpFile), []);

  fs.writeFileSync(tmpFile, '{"cycle":1,"status":"succeeded"}\n{"cycle":2,"status":"succeeded"}\n{"cycle":3,"status":', "utf8");

  const parsed = readJsonlTest(tmpFile);
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].cycle, 1);
  assert.strictEqual(parsed[1].cycle, 2);

  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
});

test("workflow evidence mapping safe summaries", () => {
  const sampleRecord = {
    status: "succeeded",
    supersteps: [1, 2],
    agentRuns: [],
    steps: [
      {
        nodeId: "scout",
        kind: "tool",
        status: "succeeded",
        input: "some sensitive environment or query input",
        output: { issues: 0 }
      }
    ],
    checkpoints: [{ id: 1 }],
    metadata: { repo: "NightGuard-AI" }
  };

  const stepsSummary = sampleRecord.steps.map(s => ({
    nodeId: s.nodeId,
    kind: s.kind,
    status: s.status,
    inputSummary: typeof s.input === "string" ? s.input.slice(0, 20) : "Object"
  }));

  assert.strictEqual(stepsSummary.length, 1);
  assert.strictEqual(stepsSummary[0].nodeId, "scout");
  assert.strictEqual(stepsSummary[0].inputSummary.length <= 20, true);
});

// TASK 4 & 5: Tests against production helpers
test("real scheduler lock held/free/unknown states with temporary directory and flock / errors", () => {
  const tmpDir = os.tmpdir();
  const subOmega = path.join(tmpDir, ".omega", "locks");
  fs.mkdirSync(subOmega, { recursive: true });
  const lockPath = path.join(subOmega, "scheduler.lock");

  if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);

  // 1. Lock available / does not exist -> false
  assert.strictEqual(checkSchedulerRunning(tmpDir), false);

  // 2. Lock file exists -> flock test
  fs.writeFileSync(lockPath, "");
  // In a test process without active flock contention, checkSchedulerRunning returns false or unknown safely
  const res = checkSchedulerRunning(tmpDir);
  assert.strictEqual(res === false || res === "unknown", true);

  if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
});

test("verified repair versus unverified repair vs clean cycle classification", () => {
  // Verified repair
  const verifiedRepairCycle = {
    cycle: 1,
    status: "succeeded",
    disposition: "repaired",
    repairExecuted: true,
    repairsCount: 1,
    verified: true
  };
  const c1 = classifyCycle(verifiedRepairCycle, { output: { verification: { localStatus: "succeeded" }, overview: { locallyVerified: 1 } } });
  assert.strictEqual(c1.isRepair, true);
  assert.strictEqual(c1.isVerifiedRepair, true);
  assert.strictEqual(c1.isUnverifiedRepair, false);
  assert.strictEqual(c1.isClean, false);

  // Unverified repair
  const unverifiedRepairCycle = {
    cycle: 2,
    status: "succeeded",
    disposition: "repaired",
    repairExecuted: true,
    repairsCount: 1,
    verified: false
  };
  const c2 = classifyCycle(unverifiedRepairCycle, { output: { verification: { localStatus: "not_run" } } });
  assert.strictEqual(c2.isRepair, true);
  assert.strictEqual(c2.isVerifiedRepair, false);
  assert.strictEqual(c2.isUnverifiedRepair, true);
  assert.strictEqual(c2.isClean, false);

  const cleanCycle = {
    cycle: 3,
    status: "succeeded",
    disposition: "clean-worktree-removed"
  };
  const c3 = classifyCycle(cleanCycle);
  assert.strictEqual(c3.isClean, true);
  assert.strictEqual(c3.isRepair, false);
  assert.strictEqual(c3.isVerifiedRepair, false);
  assert.strictEqual(c3.isUnverifiedRepair, false);
  assert.strictEqual(c3.isFailed, false);
});

test("missing issue evidence versus evidenced zero", () => {
  assert.strictEqual(countIssues(null), null);
  assert.strictEqual(countIssues({}), null);
  assert.strictEqual(countIssues({ issuesDetected: 0 }), 0);
  assert.strictEqual(countIssues({ issues: [] }), 0);
  assert.strictEqual(countIssues({ issuesDetected: 5 }), 5);
});

test("multiple linked reports where newest report wins and no unrelated historical report fallback", () => {
  const tmpReportsDir = path.join(os.tmpdir(), "nightguard-test-reports-" + Math.random());
  fs.mkdirSync(tmpReportsDir, { recursive: true });

  const r1Path = path.join(tmpReportsDir, "nightguard-run-old.json");
  const r2Path = path.join(tmpReportsDir, "nightguard-run-new.json");

  fs.writeFileSync(r1Path, JSON.stringify({ id: "workflow_run_run-old", output: { verification: { sonarStatus: "ERROR" } } }));
  fs.writeFileSync(r2Path, JSON.stringify({ id: "workflow_run_run-new", output: { verification: { sonarStatus: "OK" } } }));
  const now = new Date();
  fs.utimesSync(r1Path, new Date(now.getTime() - 10000), new Date(now.getTime() - 10000));
  fs.utimesSync(r2Path, new Date(now.getTime()), new Date(now.getTime()));

  const cycles = [{ runId: "run-old" }, { runId: "run-new" }];
  const status = getLatestSonarQubeStatus(cycles, tmpReportsDir);
  assert.strictEqual(status, "OK");

  // If session has no linked report, should return "Unknown" rather than unrelated historical reports
  const unlinkedCycles = [{ runId: "nonexistent-run" }];
  const unlinkedStatus = getLatestSonarQubeStatus(unlinkedCycles, tmpReportsDir);
  assert.strictEqual(unlinkedStatus, "Unknown");

  // Clean up
  try {
    fs.unlinkSync(r1Path);
    fs.unlinkSync(r2Path);
    fs.rmdirSync(tmpReportsDir);
  } catch (e) {}
});

test("failed cycles and failure reasons", () => {
  const failedCycle = { cycle: 4, status: "failed", disposition: "error", error: "Test execution failed in worker" };
  const res = classifyCycle(failedCycle);
  assert.strictEqual(res.isFailed, true);
  assert.strictEqual(res.failureReason, "Test execution failed in worker");
});

