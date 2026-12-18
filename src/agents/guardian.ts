import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath } from "node:fs/promises";
import { createHash } from "node:crypto";

const execute = promisify(execFile);

interface RepairEvidence {
  status: string;
  taskId: string;
  branch: string;
  workspace: string;
  file: string;
  diff: string;
}

export async function runGuardian(repair: RepairEvidence) {
  const startedAt = new Date().toISOString();
  const checks: {
    name: string;
    passed: boolean;
    output: string;
  }[] = [];

  if (repair.status !== "repaired_pending_verification") {
    throw new Error("Repair is not eligible for verification");
  }

  const root = await realpath(repair.workspace);

  const git = async (...args: string[]) => {
    const result = await execute("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: 15000
    });
    return result.stdout;
  };

  const branch = (await git(
    "branch", "--show-current"
  )).trim();

  if (
    branch !== repair.branch ||
    !branch.startsWith("repair/")
  ) {
    throw new Error("Invalid repair branch");
  }

  const repoRoot = (await git(
    "rev-parse", "--show-toplevel"
  )).trim();

  if (await realpath(repoRoot) !== root) {
    throw new Error("Invalid repository root");
  }

  const head = (await git("rev-parse", "HEAD")).trim();

  const verifyWorkspace = async () => {
    const status = await git(
      "status", "--porcelain", "-z", "--untracked-files=all"
    );

    if (status !== ` M ${repair.file}\0`) {
      throw new Error("Unexpected workspace changes");
    }

    const diff = await git("diff", "--", repair.file);

    if (diff !== repair.diff) {
      throw new Error("Repair diff does not match evidence");
    }

    if ((await git("rev-parse", "HEAD")).trim() !== head) {
      throw new Error("Unexpected revision change");
    }

    if ((await git("branch", "--show-current")).trim() !== branch) {
      throw new Error("Unexpected branch change");
    }

    await git("diff", "--check");
  };

  console.log("[GUARDIAN] Started:", startedAt);
  console.log("[GUARDIAN] Branch:", branch);

  await verifyWorkspace();

  console.log("[GUARDIAN] Repair integrity verified");

  const env: NodeJS.ProcessEnv = {};

  for (const key of [
    "PATH", "HOME", "USER", "LANG", "LC_ALL", "TMPDIR"
  ]) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key];
    }
  }

  const runCheck = async (
    name: string,
    command: string,
    args: string[]
  ) => {
    console.log("[GUARDIAN] Running:", name);

    try {
      const result = await execute(command, args, {
        cwd: root,
        env,
        encoding: "utf8",
        timeout: 180000,
        maxBuffer: 4 * 1024 * 1024
      });

      checks.push({
        name,
        passed: true,
        output: result.stdout + result.stderr
      });

      console.log("[GUARDIAN] PASS:", name);
      return true;
    } catch {
      checks.push({
        name,
        passed: false,
        output: "Command failed or exceeded execution limits"
      });

      console.log("[GUARDIAN] FAIL:", name);
      return false;
    }
  };

  const installed = await runCheck(
    "Dependency installation",
    "npm",
    ["ci", "--ignore-scripts"]
  );

  if (installed) {
    await runCheck(
      "TypeScript validation",
      "npm",
      ["run", "typecheck"]
    );

    await runCheck(
      "Automated tests",
      "npm",
      ["test"]
    );
  }

  await verifyWorkspace();

  const passed =
    checks.length === 3 &&
    checks.every(check => check.passed);

  return {
    agent: "Guardian",
    taskId: repair.taskId,
    branch,
    workspace: root,
    file: repair.file,
    baseCommit: head,
    diffSha256: createHash("sha256")
      .update(repair.diff)
      .digest("hex"),
    startedAt,
    completedAt: new Date().toISOString(),
    status: passed
      ? "local_verification_passed"
      : "verification_failed",
    checks,
    sonarVerification: "pending",
    humanApproval: "pending",
    mergeAllowed: false
  };
}
