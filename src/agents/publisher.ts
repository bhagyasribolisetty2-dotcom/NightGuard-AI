import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

import {
  assertPublishable,
  type PublishEvidence
} from "./publish-policy.js";

const execute = promisify(execFile);

export async function verifyPublishingWorkspace(
  evidence: PublishEvidence,
  repository: string
) {
  assertPublishable(evidence);

  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository)) {
    throw new Error("Invalid repository identity");
  }

  const { repair, verification } = evidence;
  const root = await realpath(repair.workspace);

  if (root !== repair.workspace) {
    throw new Error("Workspace path mismatch");
  }

  const git = async (...args: string[]) => {
    const result = await execute(
      "/usr/bin/git",
      [
        "-c", "core.fsmonitor=false",
        "-c", "core.hooksPath=/dev/null",
        ...args
      ],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "C",
          LC_ALL: "C",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0"
        }
      }
    );

    return result.stdout;
  };

  const repositoryRoot = (
    await git("rev-parse", "--show-toplevel")
  ).trim();

  if (await realpath(repositoryRoot) !== root) {
    throw new Error("Invalid repository root");
  }

  const origin = (
    await git("remote", "get-url", "origin")
  ).trim();

  const pushOrigin = (
    await git("remote", "get-url", "--push", "--all", "origin")
  ).trim();

  const expectedOrigin =
    `https://github.com/${repository}`;

  const allowedOrigins = [
    expectedOrigin,
    `${expectedOrigin}.git`
  ];

  if (
    !allowedOrigins.includes(origin) ||
    !allowedOrigins.includes(pushOrigin)
  ) {
    throw new Error("Repository origin mismatch");
  }

  const branch = (
    await git("branch", "--show-current")
  ).trim();

  if (branch !== repair.branch) {
    throw new Error("Repair branch mismatch");
  }

  const head = (
    await git("rev-parse", "HEAD")
  ).trim();

  if (head !== verification.baseCommit) {
    throw new Error("Workspace revision changed");
  }

  const target = join(root, repair.file);

  if (
    await realpath(target) !== target ||
    !(await lstat(target)).isFile()
  ) {
    throw new Error("Unsafe publishing target");
  }

  await git(
    "ls-files",
    "--error-unmatch",
    "--",
    repair.file
  );

  const status = await git(
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all"
  );

  if (status !== ` M ${repair.file}\0`) {
    throw new Error("Unexpected workspace changes");
  }

  const diff = await git(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--",
    repair.file
  );

  const hash = createHash("sha256")
    .update(diff)
    .digest("hex");

  if (
    diff !== repair.diff ||
    hash !== verification.diffSha256
  ) {
    throw new Error("Workspace diff changed");
  }

  await git("diff", "--check");

  console.log("[PUBLISHER] Workspace integrity verified");

  return {
    status: "ready_for_commit",
    repository,
    workspace: root,
    branch,
    baseCommit: head,
    file: repair.file,
    diffSha256: hash,
    verifiedAt: new Date().toISOString(),
    published: false,
    mergeAllowed: false
  };
}
