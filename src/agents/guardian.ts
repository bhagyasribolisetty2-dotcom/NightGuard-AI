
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
    "status",
    "--porcelain=v1",
    "--untracked-files=all"
  );

  const entries = status
    .split("\n")
    .filter(line => line.length > 0);

  if (
    entries.length !== 1 ||
    entries[0] !== ` M ${repair.file}`
  ) {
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

  // These checks are deliberately NOT executed here.
  // Target repository scripts are untrusted code.
  const checks = [
    {
      name: "Dependency installation",
      passed: false,
      output: "Not run: automatic dependency installation is disabled for untrusted repositories."
    },
    {
      name: "TypeScript validation",
      passed: false,
      output: "Not run: repository scripts require an isolated verification environment."
    },
    {
      name: "Automated tests",
      passed: false,
      output: "Not run: repository scripts require an isolated verification environment."
    }
  ];

  // Recheck the repair after integrity inspection.
  await verifyWorkspace();

  const integrityChecks = [
    {
      name: "Repair diff matches supplied evidence",
      passed: true
    },
    {
      name: "Branch and base revision remain unchanged",
      passed: true
    },
    {
      name: "No unexpected workspace changes",
      passed: true
    },
    {
      name: "Git diff whitespace validation",
      passed: true
    }
  ];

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

    status: "verification_pending",
    integrityStatus: "integrity_verified",
    integrityChecks,
    checks,

    sonarVerification: "pending",
    humanApproval: "pending",
    mergeAllowed: false
  };
}
