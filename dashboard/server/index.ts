
import express, { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { FileWorkflowRunStore } from "@future-agi/omega-core";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  getGitHubAppConfig,
  exchangeGitHubCode,
  getGitHubUser,
  findAccountInstallation,
  listInstallationRepositories,
  verifyInstallationContentsAccess
} from "./github-app.js";
import { createSchedulerControlRouter } from "./scheduler-control.js";
import { getDashboardSonarStatus } from "./sonarqube.js";
import { createSonarDashboardRouter } from "./sonar-dashboard.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
app.use(express.json());

const ROOT = path.resolve(__dirname, "../..");
const OMEGA_STORE_PATH = path.join(ROOT, ".omega", "nightguard");
const REPORTS_PATH = path.join(ROOT, "reports");
const SESSIONS_PATH = path.join(REPORTS_PATH, "nightshift-sessions");
const GITHUB_AUTH_PATH = path.join(
  process.env.HOME || process.env.USERPROFILE || ".",
  ".config",
  "nightguard",
  "github-auth.json"
);

type GitHubAuth = {
  account: string;
  accountId: number;
  installationId: number;
  connectedAt: string;
};

const pendingGitHubStates = new Map<string, number>();

function readGitHubAuth(): GitHubAuth | null {
  try {
    if (!fs.existsSync(GITHUB_AUTH_PATH)) return null;
    return JSON.parse(fs.readFileSync(GITHUB_AUTH_PATH, "utf8"));
  } catch {
    return null;
  }
}

function saveGitHubAuth(auth: GitHubAuth): void {
  fs.mkdirSync(path.dirname(GITHUB_AUTH_PATH), {
    recursive: true,
    mode: 0o700
  });

  const tempPath = `${GITHUB_AUTH_PATH}.${process.pid}.tmp`;

  fs.writeFileSync(tempPath, JSON.stringify(auth, null, 2), {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx"
  });

  fs.renameSync(tempPath, GITHUB_AUTH_PATH);
  fs.chmodSync(GITHUB_AUTH_PATH, 0o600);
}

function getOAuthStateCookie(req: Request): string | null {
  const cookieHeader = req.headers.cookie || "";

  const cookie = cookieHeader
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith("ng_github_oauth_state="));

  return cookie
    ? decodeURIComponent(cookie.substring("ng_github_oauth_state=".length))
    : null;
}

function clearOAuthStateCookie(res: Response): void {
  res.setHeader(
    "Set-Cookie",
    "ng_github_oauth_state=; HttpOnly; SameSite=Lax; Path=/api/github; Max-Age=0"
  );
}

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
      return false;
    } else if (res.status === 75) {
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

  const repairExecuted = c.repairExecuted === true || c.repaired === true || disposition === "repaired" || c.repairApplied === true || (reportData?.output?.repair && reportData.output.repair !== null);

  const verifiedEvidence = c.verified === true || reportData?.output?.verification?.localStatus === "succeeded" || (reportData?.output?.overview?.locallyVerified !== undefined && reportData.output.overview.locallyVerified > 0);

  const hasRepairEvidence = repairExecuted;
  const isRepair = Boolean(hasRepairEvidence && disposition !== "clean-worktree-removed" && disposition !== "clean" && disposition !== "no_repair_required");

  const isVerifiedRepair = isRepair && verifiedEvidence;
  const isUnverifiedRepair = isRepair && !verifiedEvidence;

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

// 4. REPORT AND METRIC ACCURACY HELPERS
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
    linkedReports.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const newest = linkedReports[0].reportData;
    return newest.output?.verification?.sonarStatus || newest.output?.scout?.originalQualityGate || newest.output?.scout?.qualityGate || newest.sonarQubeStatus || newest.qualityGate || newest.sonarQube || "Unknown";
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

app.get("/api/evidence", (req: Request, res: Response) => {
  try {
    if (!fs.existsSync(REPORTS_PATH)) {
      return res.json([]);
    }

    const prefixes = [
      "nightguard-",
      "scout-",
      "surgeon-",
      "guardian-",
      "morning-",
      "quality-repair-"
    ];

    const files = fs.readdirSync(REPORTS_PATH)
      .filter(file => file.endsWith(".json") && prefixes.some(prefix => file.startsWith(prefix)));

    const evidence = [];

    for (const file of files) {
      try {
        const filePath = path.join(REPORTS_PATH, file);
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) continue;

        const record = JSON.parse(fs.readFileSync(filePath, "utf8"));
        const prefix = prefixes.find(value => file.startsWith(value)) || "report";
        const inferredAgent = prefix.replace(/-$/, "");
        const agent = String(record.agent || inferredAgent);
        const status = String(record.status || record.output?.status || "recorded");

        let kind = "report";
        if (prefix === "surgeon-" || prefix === "quality-repair-") kind = "diff";
        else if (prefix === "scout-") kind = "scout";
        else if (prefix === "guardian-") kind = "guardian";

        const createdAt =
          record.generatedAt ||
          record.completedAt ||
          record.endedAt ||
          record.startedAt ||
          stat.mtime.toISOString();

        evidence.push({
          id: file,
          title: `${agent} · ${status.replace(/[_-]+/g, " ")}`,
          kind,
          createdAt: String(createdAt),
          agent,
          sha256: record.diffSha256 || null,
          url: null
        });
      } catch (e) {
        // Ignore malformed individual evidence files.
      }
    }

    evidence.sort((a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    res.json(evidence);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Morning Report API
app.get("/api/morning-report", (req: Request, res: Response) => {
  try {
    const filePath = path.join(
      REPORTS_PATH,
      "morning-2026-12-18T14-21-12-520Z.json",
    );

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return res.status(404).json({ error: "Morning report not found" });
    }

    const report = JSON.parse(fs.readFileSync(filePath, "utf8"));

    res.setHeader("Cache-Control", "no-store");
    return res.json(report);
  } catch (err) {
    console.error("Could not load Morning Report:", err);
    return res.status(500).json({ error: "Could not load Morning Report" });
  }
});

app.get("/api/reports", (req: Request, res: Response) => {
  try {
    if (!fs.existsSync(REPORTS_PATH)) {
      return res.json([]);
    }

    const files = fs.readdirSync(REPORTS_PATH);
    const reportFiles = files.filter(
      (f) => f.startsWith("nightguard-") && f.endsWith(".json"),
    );

    const reports = [];

    for (const file of reportFiles) {
      try {
        const content = fs.readFileSync(
          path.join(REPORTS_PATH, file),
          "utf8",
        );

        const report = JSON.parse(content);

        reports.push({
          ...report,
          cycleRunId: file.replace(/\.json$/, ""),
        });
      } catch (error) {
        console.error(`Could not read report ${file}:`, error);
      }
    }

    res.json(reports);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
// Read-only SonarCloud status for the explicitly verified dashboard project.
app.get("/api/sonar/status", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");

  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const config = readDashboardConfig();

  if (!config) {
    return res.status(400).json({
      error: "Save a repository configuration first."
    });
  }

  if (!config.analysisEnabled || !config.confirmedForAnalysis) {
    return res.status(403).json({
      error: "Enable analysis and verify GitHub repository access first."
    });
  }

  try {
    const result = await getDashboardSonarStatus(config);
    return res.json(result);
  } catch (error) {
    console.error("Dashboard SonarCloud request failed:", error);

    return res.status(502).json({
      error: error instanceof Error
        ? error.message
        : "Could not retrieve SonarCloud results."
    });
  }
});
app.use(
  "/api/scheduler",
  createSchedulerControlRouter({
    rootPath: ROOT,
    readConfig: readDashboardConfig,
    isAllowedOrigin: isAllowedDashboardOrigin
  })
);
// GitHub App connection status.
app.get("/api/github/status", (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const auth = readGitHubAuth();

  return res.json({
    connected: Boolean(auth),
    account: auth?.account || null,
    connectedAt: auth?.connectedAt || null
  });
});

// Persistent local dashboard configuration. Secrets and GitHub tokens are never stored here.
const DASHBOARD_CONFIG_PATH = path.join(OMEGA_STORE_PATH, "dashboard-config.json");

type DashboardConfig = {
  repository: string;
  branch: string;
  projectFolder: string;
  analysisEnabled: boolean;
  repairEnabled: boolean;
  publishingEnabled: false;
  confirmedForAnalysis: boolean;
  updatedAt: string;
};

function isAllowedDashboardOrigin(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return true;

  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
      parsed.port === "3000";
  } catch {
    return false;
  }
}

function readDashboardConfig(): DashboardConfig | null {
  try {
    if (!fs.existsSync(DASHBOARD_CONFIG_PATH)) return null;
    const parsed = JSON.parse(fs.readFileSync(DASHBOARD_CONFIG_PATH, "utf8"));
    if (
      typeof parsed.repository !== "string" ||
      typeof parsed.branch !== "string" ||
      typeof parsed.projectFolder !== "string"
    ) return null;
    return parsed as DashboardConfig;
  } catch {
    return null;
  }
}
// Read-only SonarQube Cloud results for the verified dashboard repository.
app.use(
  "/api/sonar",
  createSonarDashboardRouter({
    readConfig: readDashboardConfig,
    isAllowedOrigin: isAllowedDashboardOrigin
  })
);

app.get("/api/config", (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  return res.json(readDashboardConfig());
});

app.post("/api/config", async (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  try {
    const body = req.body ?? {};
    const repository = typeof body.repository === "string"
      ? body.repository.trim()
      : "";
    const branch = typeof body.branch === "string"
      ? body.branch.trim()
      : "";
    const projectFolder = typeof body.projectFolder === "string"
      ? body.projectFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")
      : "";

    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
      return res.status(400).json({ error: "Choose a valid owner/repository." });
    }

    if (
      !branch ||
      branch.startsWith("-") ||
      branch.includes("..") ||
      branch.includes("//") ||
      /[\s~^:?*[\]\\]/.test(branch) ||
      branch.endsWith("/") ||
      branch.endsWith(".")
    ) {
      return res.status(400).json({ error: "Enter a valid Git branch name." });
    }

    const folderParts = projectFolder.split("/");
    if (
      !projectFolder ||
      projectFolder.startsWith(".") ||
      folderParts.some((part: string) =>
        !part || part === "." || part === ".." || part.startsWith(".")
      ) ||
      projectFolder.includes("\\")
    ) {
      return res.status(400).json({ error: "Enter a safe project folder path relative to the repository root." });
    }

    if (
      typeof body.analysisEnabled !== "boolean" ||
      typeof body.repairEnabled !== "boolean"
    ) {
      return res.status(400).json({ error: "Analysis and repair permissions must be explicitly selected." });
    }

    const auth = readGitHubAuth();

    if (!auth) {
      return res.status(401).json({
        error: "Connect your GitHub account before saving repository settings."
      });
    }

    const repositories = await listInstallationRepositories(
      auth.installationId
    );

    const selectedRepo = repositories.find(
      repo => repo.nameWithOwner.toLowerCase() === repository.toLowerCase()
    );

    if (!selectedRepo) {
      return res.status(403).json({
        error: "The selected repository is not available to the authenticated GitHub account."
      });
    }

    const config: DashboardConfig = {
      repository: selectedRepo.nameWithOwner,
      branch,
      projectFolder,
      analysisEnabled: body.analysisEnabled,
      repairEnabled: body.repairEnabled,
      publishingEnabled: false,
      confirmedForAnalysis: false,
      updatedAt: new Date().toISOString()
    };

    fs.mkdirSync(OMEGA_STORE_PATH, { recursive: true, mode: 0o700 });
    fs.chmodSync(OMEGA_STORE_PATH, 0o700);

    const temporaryPath =
      `${DASHBOARD_CONFIG_PATH}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;

    fs.writeFileSync(temporaryPath, JSON.stringify(config, null, 2), {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx"
    });

    fs.renameSync(temporaryPath, DASHBOARD_CONFIG_PATH);
    fs.chmodSync(DASHBOARD_CONFIG_PATH, 0o600);

    return res.json({ saved: true, config });
  } catch (error: any) {
    console.error("Could not save dashboard configuration:", error);
    return res.status(500).json({
      error: "Could not save configuration. Check GitHub App access and dashboard server logs."
    });
  }
});

// Verify read-only access to the selected project folder.
app.get("/api/github/verify", async (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const auth = readGitHubAuth();
  const config = readDashboardConfig();

  if (!auth || !config) {
    return res.status(400).json({
      accessible: false,
      error: "Connect GitHub and save a repository configuration first."
    });
  }

  const [owner, repo] = config.repository.split("/");

  if (!owner || !repo) {
    return res.status(400).json({
      accessible: false,
      error: "Invalid repository configuration."
    });
  }

  try {
    const result = await verifyInstallationContentsAccess(
      auth.installationId,
      owner,
      repo,
      config.projectFolder,
      config.branch
    );

    // Only mark the repository as confirmed after GitHub access succeeds.
    if (result.accessible) {
      const updatedConfig: DashboardConfig = {
        ...config,
        confirmedForAnalysis: true,
        updatedAt: new Date().toISOString()
      };

      fs.mkdirSync(OMEGA_STORE_PATH, {
        recursive: true,
        mode: 0o700
      });

      const temporaryPath =
        `${DASHBOARD_CONFIG_PATH}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;

      fs.writeFileSync(
        temporaryPath,
        JSON.stringify(updatedConfig, null, 2),
        {
          encoding: "utf8",
          mode: 0o600,
          flag: "wx"
        }
      );

      fs.renameSync(temporaryPath, DASHBOARD_CONFIG_PATH);
      fs.chmodSync(DASHBOARD_CONFIG_PATH, 0o600);
    }

    return res.json(result);
  } catch (error) {
    console.error("GitHub contents access verification failed:", error);

    return res.status(502).json({
      accessible: false,
      error: "GitHub App could not read the selected project folder. Check App Contents permission and repository installation."
    });
  }
});

// Begin GitHub OAuth authorization.
app.get("/api/github/authorize", (req: Request, res: Response) => {
  try {
    const config = getGitHubAppConfig();
    const state = randomBytes(32).toString("hex");

    pendingGitHubStates.set(state, Date.now() + 5 * 60 * 1000);

    for (const [key, expiry] of pendingGitHubStates) {
      if (expiry < Date.now()) pendingGitHubStates.delete(key);
    }

    res.setHeader(
      "Set-Cookie",
      `ng_github_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/api/github; Max-Age=300`
    );

    const authorizeUrl = new URL(
      "https://github.com/login/oauth/authorize"
    );

    authorizeUrl.searchParams.set("client_id", config.clientId);
    authorizeUrl.searchParams.set("redirect_uri", config.callbackUrl);
    authorizeUrl.searchParams.set("state", state);
    authorizeUrl.searchParams.set("allow_signup", "false");

    return res.redirect(authorizeUrl.toString());
  } catch (error) {
    console.error("GitHub authorization setup failed:", error);
    return res.status(503).send(
      "GitHub App is not configured. Check the local credential setup."
    );
  }
});

// GitHub OAuth callback.
app.get("/api/github/callback", async (req: Request, res: Response) => {
  clearOAuthStateCookie(res);

  const code = typeof req.query.code === "string"
    ? req.query.code
    : "";

  const state = typeof req.query.state === "string"
    ? req.query.state
    : "";

  const cookieState = getOAuthStateCookie(req);

  if (
    !code ||
    !state ||
    !cookieState ||
    state.length !== cookieState.length ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(cookieState)) ||
    !pendingGitHubStates.has(state) ||
    (pendingGitHubStates.get(state) || 0) < Date.now()
  ) {
    pendingGitHubStates.delete(state);
    return res.status(400).send(
      "GitHub authorization failed: invalid or expired state. Please try again."
    );
  }

  pendingGitHubStates.delete(state);

  try {
    const accessToken = await exchangeGitHubCode(code);
    const user = await getGitHubUser(accessToken);
    const installationId = await findAccountInstallation(user.login);

    saveGitHubAuth({
      account: user.login,
      accountId: user.id,
      installationId,
      connectedAt: new Date().toISOString()
    });

    return res.redirect("http://127.0.0.1:3000/?github=connected");
  } catch (error) {
    console.error("GitHub callback failed:", error);
    return res.status(403).send(
      "GitHub authorization could not be completed. Confirm that NightGuard AI is installed on your account and try again."
    );
  }
});

// Disconnect the GitHub account from this local dashboard.
app.post("/api/github/disconnect", (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  try {
    if (fs.existsSync(GITHUB_AUTH_PATH)) {
      fs.unlinkSync(GITHUB_AUTH_PATH);
    }

    return res.json({ disconnected: true });
  } catch {
    return res.status(500).json({
      error: "Could not disconnect the GitHub account."
    });
  }
});

// List repositories available to the installed GitHub App.
app.get("/api/github/repositories", async (req: Request, res: Response) => {
  if (!isAllowedDashboardOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  try {
    const auth = readGitHubAuth();

    if (!auth) {
      return res.status(401).json({
        error: "Connect your GitHub account first."
      });
    }

    const repositories = await listInstallationRepositories(
      auth.installationId
    );

    return res.json(repositories);
  } catch (error) {
    console.error("GitHub repository discovery failed:", error);

    return res.status(503).json({
      error: "Could not retrieve repositories from the GitHub App installation."
    });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PORT = process.env.PORT || 3001;
  app.listen(Number(PORT), "127.0.0.1", () => {
    console.log(`NightGuard Dashboard API running on http://127.0.0.1:${PORT}`);
  });
}

export default app;
