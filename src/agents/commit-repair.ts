import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";

import {
  verifyPublishingWorkspace
} from "./publisher.js";

import type {
  PublishEvidence
} from "./publish-policy.js";

const execute = promisify(execFile);

export async function createVerifiedCommit(
  evidence: PublishEvidence,
  repository: string
) {
  const verified = await verifyPublishingWorkspace(
    evidence,
    repository
  );

  const git = async (...args: string[]) => {
    const result = await execute(
      "/usr/bin/git",
      [
        "-c", "core.hooksPath=/dev/null",
        "-c", "core.fsmonitor=false",
        "-c", "commit.gpgsign=false",
        ...args
      ],
      {
        cwd: verified.workspace,
        encoding: "utf8",
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "C",
          LC_ALL: "C",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_TERMINAL_PROMPT: "0"
        }
      }
    );

    return result.stdout;
  };

  const assertIdentity = async () => {
    const head = (
      await git("rev-parse", "HEAD")
    ).trim();

    const branch = (
      await git("branch", "--show-current")
    ).trim();

    if (
      head !== verified.baseCommit ||
      branch !== verified.branch
    ) {
      throw new Error("Commit workspace identity changed");
    }
  };

  await assertIdentity();

  await git("add", "--", verified.file);

  const status = await git(
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all"
  );

  if (status !== `M  ${verified.file}\0`) {
    throw new Error("Unexpected staged workspace state");
  }

  const stagedDiff = await git(
    "diff",
    "--cached",
    "--no-ext-diff",
    "--no-textconv",
    "--",
    verified.file
  );

  const stagedHash = createHash("sha256")
    .update(stagedDiff)
    .digest("hex");

  if (
    stagedHash !== verified.diffSha256 ||
    stagedDiff !== evidence.repair.diff
  ) {
    throw new Error("Staged repair integrity mismatch");
  }

  await git("diff", "--cached", "--check");

  await assertIdentity();

  await git(
    "commit",
    "-m",
    "NightGuard: apply verified SonarQube repair"
  );

  const commit = (
    await git("rev-parse", "HEAD")
  ).trim();

  const parents = (
    await git("rev-list", "--parents", "-n", "1", commit)
  ).trim();

  if (parents !== `${commit} ${verified.baseCommit}`) {
    throw new Error("Unexpected repair commit ancestry");
  }

  const changedFiles = await git(
    "diff",
    "--name-only",
    "-z",
    verified.baseCommit,
    commit
  );

  if (changedFiles !== `${verified.file}\0`) {
    throw new Error("Commit contains unauthorized files");
  }

  const committedDiff = await git(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    verified.baseCommit,
    commit,
    "--",
    verified.file
  );

  const committedHash = createHash("sha256")
    .update(committedDiff)
    .digest("hex");

  if (
    committedHash !== verified.diffSha256 ||
    committedDiff !== evidence.repair.diff
  ) {
    throw new Error("Committed repair integrity mismatch");
  }

  if (
    (await git("branch", "--show-current")).trim() !==
    verified.branch
  ) {
    throw new Error("Repair branch changed during commit");
  }

  if ((await git("status", "--porcelain")).trim()) {
    throw new Error("Workspace is not clean after commit");
  }

  console.log("[PUBLISHER] Verified commit created");
  console.log("[PUBLISHER] Commit:", commit);

  return {
    ...verified,
    status: "committed_pending_push",
    commit,
    committedAt: new Date().toISOString(),
    committedDiffSha256: committedHash,
    published: false,
    mergeAllowed: false
  };
}
