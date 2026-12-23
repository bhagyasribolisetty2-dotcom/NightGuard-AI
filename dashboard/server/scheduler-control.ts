
import express, { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

type SchedulerConfig = {
  repository: string;
  branch: string;
  projectFolder: string;
  analysisEnabled: boolean;
  repairEnabled: boolean;
  publishingEnabled: false;
  confirmedForAnalysis: boolean;
};

type Dependencies = {
  rootPath: string;
  readConfig: () => SchedulerConfig | null;
  isAllowedOrigin: (req: Request) => boolean;
};

export function createSchedulerControlRouter({
  rootPath,
  readConfig,
  isAllowedOrigin
}: Dependencies) {
  const router = express.Router();

  const lockDir = path.join(rootPath, ".omega", "locks");
  const lockPath = path.join(lockDir, "scheduler.lock");
  const pidPath = path.join(lockDir, "scheduler.pid");
  const scriptPath = path.join(
    rootPath,
    "scripts",
    "nightshift-scheduler.sh"
  );
  const logPath = path.join(
    rootPath,
    "reports",
    "scheduler-control.log"
  );

  function readPid(): number | null {
    try {
      const pid = Number(fs.readFileSync(pidPath, "utf8").trim());
      return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }

  function processExists(pid: number): boolean {
    try {
      return spawnSync("kill", ["-0", String(pid)], {
        timeout: 2000
      }).status === 0;
    } catch {
      return false;
    }
  }

  function isOurSchedulerProcess(pid: number): boolean {
    try {
      const result = spawnSync(
        "ps",
        ["-p", String(pid), "-o", "args="],
        { encoding: "utf8", timeout: 2000 }
      );

      return result.status === 0 &&
        result.stdout.includes(scriptPath);
    } catch {
      return false;
    }
  }

  function isLockHeld(): boolean | null {
    if (!fs.existsSync(lockPath)) return false;

    try {
      const result = spawnSync(
        "flock",
        ["-n", "-E", "75", lockPath, "true"],
        { timeout: 2000 }
      );

      if (result.error) return null;
      if (result.status === 0) return false;
      if (result.status === 75) return true;

      return null;
    } catch {
      return null;
    }
  }

  function getStatus() {
    const pid = readPid();

    const pidRunning =
      pid !== null &&
      processExists(pid) &&
      isOurSchedulerProcess(pid);

    const lockHeld = isLockHeld();

    return {
      running: pidRunning || lockHeld === true,
      pid: pidRunning ? pid : null,
      stopping: false,
      logFile: "reports/scheduler-control.log"
    };
  }

  router.get("/status", (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ error: "Origin not allowed" });
    }

    return res.json(getStatus());
  });

  router.post("/start", (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ error: "Origin not allowed" });
    }

    const config = readConfig();

    if (!config) {
      return res.status(400).json({
        error: "Save your repository configuration first."
      });
    }

    if (!config.analysisEnabled || !config.confirmedForAnalysis) {
      return res.status(403).json({
        error: "Enable analysis and verify GitHub access first."
      });
    }

    if (config.repairEnabled || config.publishingEnabled !== false) {
      return res.status(403).json({
        error: "Analysis-only start requires repair and publishing to be disabled."
      });
    }

    if (!fs.existsSync(scriptPath)) {
      return res.status(500).json({
        error: "Night shift scheduler script was not found."
      });
    }

    const sonarToken =
      process.env.NIGHTGUARD_DASHBOARD_SONAR_TOKEN ||
      process.env.SONAR_TOKEN;

    const sonarProjectKey =
      process.env.NIGHTGUARD_DASHBOARD_SONAR_PROJECT_KEY ||
      process.env.SONAR_PROJECT_KEY;

    const sonarOrganization =
      process.env.NIGHTGUARD_DASHBOARD_SONAR_ORGANIZATION ||
      process.env.SONAR_ORGANIZATION;

    const sonarHostUrl =
      process.env.SONAR_HOST_URL || "https://sonarcloud.io";

    if (!sonarToken || !sonarProjectKey || !sonarOrganization) {
      return res.status(503).json({
        error: "SonarCloud credentials are not available in the dashboard server environment."
      });
    }

    if (getStatus().running || isLockHeld() !== false) {
      return res.status(409).json({
        error: "Scheduler is already running or its lock cannot be verified."
      });
    }

    try {
      fs.mkdirSync(lockDir, {
        recursive: true,
        mode: 0o700
      });

      fs.mkdirSync(path.dirname(logPath), {
        recursive: true,
        mode: 0o700
      });

      const logFd = fs.openSync(logPath, "a", 0o600);

      const child = spawn("bash", [scriptPath], {
        cwd: rootPath,
        detached: true,
        stdio: ["ignore", logFd, logFd],
        env: {
          ...process.env,
          SONAR_TOKEN: sonarToken,
          SONAR_PROJECT_KEY: sonarProjectKey,
          SONAR_ORGANIZATION: sonarOrganization,
          SONAR_HOST_URL: sonarHostUrl,
          NIGHTGUARD_GITHUB_REPO: config.repository,
          NIGHTGUARD_TARGET_BRANCH: config.branch,
          NIGHTGUARD_PROJECT_FOLDER: config.projectFolder,
          NIGHTGUARD_ANALYSIS_ENABLED: "true",
          NIGHTGUARD_REPAIR_ENABLED: "false",
          NIGHTGUARD_ENABLE_PUBLISH: "0"
        }
      });

      child.once("error", error => {
        console.error("Scheduler spawn error:", error);
      });

      child.once("spawn", () => {
        try {
          const temporaryPath = `${pidPath}.${process.pid}.tmp`;

          fs.writeFileSync(temporaryPath, String(child.pid), {
            encoding: "utf8",
            mode: 0o600
          });

          fs.renameSync(temporaryPath, pidPath);
        } catch (error) {
          console.error("Could not save scheduler PID:", error);
          try {
            child.kill("SIGTERM");
          } catch {}
        }
      });

      child.unref();

      return res.status(202).json({
        started: true,
        pid: child.pid,
        logFile: "reports/scheduler-control.log"
      });
    } catch (error) {
      console.error("Scheduler start failed:", error);

      return res.status(500).json({
        error: "Could not start scheduler. Check the server log."
      });
    }
  });

  router.post("/stop", (req: Request, res: Response) => {
    if (!isAllowedOrigin(req)) {
      return res.status(403).json({ error: "Origin not allowed" });
    }

    const pid = readPid();

    if (
      pid === null ||
      !processExists(pid) ||
      !isOurSchedulerProcess(pid)
    ) {
      if (isLockHeld() === true) {
        return res.status(409).json({
          error: "Scheduler is active but its process could not be safely identified. It was not stopped."
        });
      }

      return res.json({
        stopped: true,
        running: false
      });
    }

    try {
      process.kill(pid, "SIGTERM");

      return res.json({
        stopped: false,
        stopping: true,
        pid,
        message: "Stop requested. The current cycle should finish before exit."
      });
    } catch (error) {
      console.error("Scheduler stop failed:", error);

      return res.status(500).json({
        error: "Could not request scheduler shutdown."
      });
    }
  });

  return router;
}
