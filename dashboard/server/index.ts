import express, { Request, Response } from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { FileWorkflowRunStore } from "@future-agi/omega-core";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

const ROOT = path.resolve(__dirname, "../..");
const OMEGA_STORE_PATH = path.join(ROOT, ".omega", "nightguard");
const REPORTS_PATH = path.join(ROOT, "reports");
const SESSIONS_PATH = path.join(REPORTS_PATH, "nightshift-sessions");

function readJsonl(filePath: string): any[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const content = fs.readFileSync(filePath, "utf8");
    const lines = content.split("\n");
    const results = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        results.push(JSON.parse(line));
      } catch (e) {}
    }
    return results;
  } catch (err) {
    return [];
  }
}

// 1. REAL SCHEDULER LOCK DETECTION
export function checkSchedulerRunning(rootPath: string = ROOT): string | boolean {
  const schedulerLockPath = path.join(rootPath, ".omega", "locks", "scheduler.lock");
  if (!fs.existsSync(schedulerLockPath)) {
    return false;
  }
  try {
    const res = spawnSync("flock", ["-n", "-E", "75", schedulerLockPath, "true"], { timeout: 2000 });
    if (res.error) {
      return "unknown";
    }
    if (res.status === 0) {
      // We acquired the lock successfully, which means scheduler was NOT holding it!
      return false;
    } else if (res.status === 75) {
      // Lock is held by active scheduler
      return true;
    } else {
      return "unknown";
    }
  } catch (e) {
    return "unknown";
  }
}

// 2. PROPER ISSUE COUNTING & NULLABLE METRICS HELPER
export function countIssues(c: any): number | null {
  if (!c) return null;
  if (typeof c.issuesDetected === "number") {
    return c.issuesDetected;
  }
  if (Array.isArray(c.issues)) {
    return c.issues.length;
  }
  if (c.output?.overview?.detectedIssues !== undefined && typeof c.output.overview.detectedIssues === "number") {
    return c.output.overview.detectedIssues;
  }
  if (c.output?.scout?.totalIssues !== undefined && typeof c.output.scout.totalIssues === "number") {
    return c.output.scout.totalIssues;
  }
  return null;
}

// 3. REAL CYCLE CLASSIFICATION & REPAIR VERIFICATION
export function classifyCycle(c: any, reportData?: any): { isClean: boolean; isRepair: boolean; isVerifiedRepair: boolean; isUnverifiedRepair: boolean; isFailed: boolean; repairsCount: number; failureReason: string | null } {
  if (!c) {
    return { isClean: false, isRepair: false, isVerifiedRepair: false, isUnverifiedRepair: false, isFailed: false, repairsCount: 0, failureReason: null };
  }
  const status = c.status;
  const disposition = c.disposition;
  const failureReason = c.error || c.failureReason || c.reason || (status === "failed" ? "Unknown failure" : null);
  const isFailed = status === "failed" || disposition === "error" || disposition === "failed";

  if (isFailed) {
    return {
      isClean: false,
      isRepair: false,
      isVerifiedRepair: false,
      isUnverifiedRepair: false,
      isFailed: true,
      repairsCount: 0,
      failureReason
    };
  }

  // Inspect report data or cycle record for execution AND verification proof
  const repairExecuted = c.repairExecuted === true || c.repaired === true || disposition === "repaired" || c.repairApplied === true || (reportData?.output?.repair && reportData.output.repair !== null);

  const verifiedEvidence = c.verified === true || reportData?.output?.verification?.localStatus === "succeeded" || (reportData?.output?.overview?.locallyVerified !== undefined && reportData.output.overview.locallyVerified > 0);

  const hasRepairEvidence = repairExecuted;
  const isRepair = Boolean(hasRepairEvidence && disposition !== "clean-worktree-removed" && disposition !== "clean" && disposition !== "no_repair_required");

  const isVerifiedRepair = isRepair && verifiedEvidence;
  const isUnverifiedRepair = isRepair && !verifiedEvidence;

  // Clean classification based on actual cycle records / dispositions
  const isClean = disposition === "clean-worktree-removed" || disposition === "clean" || disposition === "no_repair_required" || c.clean === true;

  const rawRepairsCount = c.repairsCount ?? reportData?.output?.overview?.repairsGenerated ?? (isRepair ? 1 : 0);
  const repairsCount = typeof rawRepairsCount === "number" ? rawRepairsCount : (isRepair ? 1 : 0);

  return {
    isClean: isClean && !isRepair,
    isRepair,
    isVerifiedRepair,
    isUnverifiedRepair,
    isFailed: false,
    repairsCount: isRepair ? repairsCount : 0,
    failureReason: null
  };
}

// 4. REPORT AND METRIC ACCURACY HELPERS (Newest linked report selection & SonarQube validation)
export function getLatestSessionAndCycles() {
  if (!fs.existsSync(SESSIONS_PATH)) {
    return { latestSession: null, cycles: [], sessionDir: null };
  }
  try {
    const entries = fs.readdirSync(SESSIONS_PATH, { withFileTypes: true });
    const sessions = entries
      .filter(e => e.isDirectory())
      .map(e => e.name)
      .sort();

    if (sessions.length === 0) {
      return { latestSession: null, cycles: [], sessionDir: null };
    }
    const latestSession = sessions[sessions.length - 1];
    const sessionDir = path.join(SESSIONS_PATH, latestSession);
    const cycles = readJsonl(path.join(sessionDir, "cycles.jsonl"));
    return { latestSession, cycles, sessionDir };
  } catch (e) {
    return { latestSession: null, cycles: [], sessionDir: null };
  }
}

export function getLatestSonarQubeStatus(cycles: any[], reportsPath: string = REPORTS_PATH): string {
  if (!cycles || cycles.length === 0) {
    return "Unknown";
  }

  // Collect runIds and report paths linked to cycles in chronological order, or find the newest linked report
  const linkedReports: { filePath: string; mtimeMs: number; reportData: any }[] = [];

  if (fs.existsSync(reportsPath)) {
    try {
      const files = fs.readdirSync(reportsPath);
      const runIds = new Set(cycles.map(c => c.runId).filter(Boolean));
      const reportPaths = new Set(cycles.map(c => c.report).filter(Boolean));

      for (const file of files) {
        if (!file.startsWith("nightguard-") || !file.endsWith(".json")) continue;
        const filePath = path.join(reportsPath, file);
        const fileRunId = file.replace(".json", "");

        try {
          const stat = fs.statSync(filePath);
          const content = fs.readFileSync(filePath, "utf8");
          const r = JSON.parse(content);

          const isLinked = runIds.has(fileRunId) || reportPaths.has(`reports/${file}`) || reportPaths.has(file) || (r.id && runIds.has(r.id.replace("workflow_run_", "")));
          if (isLinked) {
            linkedReports.push({ filePath, mtimeMs: stat.mtimeMs, reportData: r });
          }
        } catch (e) {}
      }
    } catch (e) {}
  }

  if (linkedReports.length > 0) {
    // Sort by newest mtimeMs or file timestamp so the newest linked report wins
    linkedReports.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const newest = linkedReports[0].reportData;
    return newest.output?.verification?.sonarStatus || newest.output?.scout?.qualityGate || newest.sonarQubeStatus || newest.qualityGate || newest.sonarQube || "Unknown";
  }

  return "Unknown";
}

app.get("/api/status", (req: Request, res: Response) => {
  try {
    const schedulerRunning = checkSchedulerRunning(ROOT);
    const { latestSession, cycles, sessionDir } = getLatestSessionAndCycles();

    let summary: any = null;
    if (sessionDir) {
      const summaryPath = path.join(sessionDir, "summary.json");
      if (fs.existsSync(summaryPath)) {
        try {
          summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
        } catch (e) {}
      }
    }

    let totalIssuesDetected: number | null = null;
    let totalRepairsExecuted: number | null = 0;
    let cleanCyclesCount = 0;
    let repairsCount = 0;
    let failedCyclesCount = 0;
    let succeededCyclesCount = 0;

    if (cycles.length > 0) {
      totalIssuesDetected = 0;
      for (const c of cycles) {
        const classification = classifyCycle(c);
        if (classification.isFailed) {
          failedCyclesCount++;
        } else {
          succeededCyclesCount++;
        }

        const issues = countIssues(c);
        if (issues !== null && totalIssuesDetected !== null) {
          totalIssuesDetected += issues;
        }

        if (classification.isClean) {
          cleanCyclesCount++;
        } else if (classification.isRepair) {
          repairsCount++;
          totalRepairsExecuted += classification.repairsCount;
        }
      }
    } else {
      totalIssuesDetected = null;
      totalRepairsExecuted = null;
    }

    const sonarQubeStatus = getLatestSonarQubeStatus(cycles, REPORTS_PATH);

    res.json({
      project: "NightGuard AI — Tech Debt Night Crew",
      tagline: "You sleep. We debug.",
      branch: "feature/nightguard-dashboard",
      schedulerRunning,
      latestSession,
      summary: {
        ...(summary || {}),
        totalCycles: summary?.totalCycles ?? cycles.length,
        succeededCycles: summary?.succeededCycles ?? summary?.succeeded ?? succeededCyclesCount,
        failedCycles: summary?.failedCycles ?? summary?.failed ?? failedCyclesCount,
        totalIssuesDetected,
        totalRepairsExecuted,
        cleanCycles: cleanCyclesCount,
        repairStatus: repairsCount > 0 ? "successful_repair" : (cycles.length > 0 ? "no_repair_required" : null)
      },
      cyclesCount: cycles.length,
      sonarQubeStatus
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/cycles", (req: Request, res: Response) => {
  try {
    const { cycles } = getLatestSessionAndCycles();
    res.json(cycles);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/runs", async (req: Request, res: Response) => {
  try {
    if (!fs.existsSync(OMEGA_STORE_PATH)) {
      return res.json([]);
    }
    const files = fs.readdirSync(OMEGA_STORE_PATH);
    const runFiles = files.filter(f => f.startsWith("nightguard-") && f.endsWith(".json") && !f.includes(".checkpoints") && !f.includes("-journal") && !f.includes("-manifest"));

    const runs = [];
    for (const file of runFiles.sort().reverse()) {
      const runId = file.replace(".json", "");
      try {
        const filePath = path.join(OMEGA_STORE_PATH, file);
        const store = new FileWorkflowRunStore(filePath);
        const records = await store.list();
        if (records.length > 0) {
          const record: any = records[0];
          const innerRun = record.run || record;
          runs.push({
            runId,
            status: innerRun.status || record.status || "unknown",
            supersteps: typeof innerRun.supersteps === "number" ? innerRun.supersteps : (innerRun.supersteps?.length || record.supersteps?.length || 0),
            steps: (innerRun.steps || record.steps || []).map((s: any) => ({
              nodeId: s.nodeId,
              kind: s.kind,
              status: s.status,
              startedAt: s.startedAt,
              endedAt: s.endedAt,
              inputSummary: s.input ? (typeof s.input === "string" ? s.input.slice(0, 100) : "Object") : null,
              outputSummary: s.output ? (typeof s.output === "string" ? s.output.slice(0, 100) : "Object") : null
            })),
            checkpointsCount: (innerRun.checkpoints || record.checkpoints || []).length,
            metadata: record.metadata || {}
          });
        }
      } catch (e) {}
    }
    res.json(runs);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/runs/:runId", async (req: Request, res: Response) => {
  try {
    const { runId } = req.params;
    const filePath = path.join(OMEGA_STORE_PATH, `${runId}.json`);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Run not found" });
    }
    const store = new FileWorkflowRunStore(filePath);
    const records = await store.list();
    if (records.length === 0) {
      return res.status(404).json({ error: "Run not found" });
    }
    const record: any = records[0];
    const innerRun = record.run || record;
    res.json({
      runId,
      status: innerRun.status || record.status || "unknown",
      supersteps: innerRun.supersteps || record.supersteps || [],
      agentRuns: innerRun.agentRuns || record.agentRuns || [],
      steps: innerRun.steps || record.steps || [],
      checkpoints: innerRun.checkpoints || record.checkpoints || [],
      streamEvents: record.streamEvents || [],
      metadata: record.metadata || {}
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/reports", (req: Request, res: Response) => {
  try {
    if (!fs.existsSync(REPORTS_PATH)) {
      return res.json([]);
    }
    const files = fs.readdirSync(REPORTS_PATH);
    const reportFiles = files.filter(f => f.startsWith("nightguard-") && f.endsWith(".json"));
    const reports = [];
    for (const file of reportFiles) {
      try {
        const content = fs.readFileSync(path.join(REPORTS_PATH, file), "utf8");
        reports.push(JSON.parse(content));
      } catch (e) {}
    }
    res.json(reports);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PORT = process.env.PORT || 3001;
  app.listen(Number(PORT), "127.0.0.1", () => {
    console.log(`NightGuard Dashboard API running on http://127.0.0.1:${PORT}`);
  });
}

export default app;
