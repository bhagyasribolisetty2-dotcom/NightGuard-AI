import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";

import { GitHubClient } from "../integrations/github.js";
import { decideRemotePublish } from "./remote-policy.js";

import {
  assertPublishable,
  type PublishEvidence
} from "./publish-policy.js";

const defaultExecute = promisify(execFile);

export type CommandExecutor = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    encoding: "utf8";
    timeout: number;
    maxBuffer: number;
  }
) => Promise<{ stdout: string }>;


export async function publishVerifiedRepair(
  evidence: PublishEvidence,
  repository: string,
  commit: string,
  execute: CommandExecutor = defaultExecute
) {
  if (process.env.NIGHTGUARD_ENABLE_PUBLISH !== "1") {
    throw new Error("Remote publishing is disabled");
  }

  assertPublishable(evidence);

  if (
    repository !==
    process.env.NIGHTGUARD_GITHUB_REPO
  ) {
    throw new Error("Repository is not authorized");
  }

  if (!/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error("Invalid repair commit");
  }

  const { repair, verification } = evidence;

  const workspace = await realpath(repair.workspace);

  if (workspace !== repair.workspace) {
    throw new Error("Workspace identity mismatch");
  }

  const env: NodeJS.ProcessEnv = {
    PATH: "/usr/bin:/bin",
    LANG: "C",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
    GH_HOST: "github.com",
    GH_NO_UPDATE_NOTIFIER: "1"
  };

  if (process.env.HOME) {
    env.HOME = process.env.HOME;
  }

  const git = async (...args: string[]) => {
    const result = await execute(
      "/usr/bin/git",
      [
        "-c", "core.hooksPath=/dev/null",
        "-c", "core.fsmonitor=false",
        "-c", "credential.helper=",
        "-c", "credential.helper=!/usr/bin/gh auth git-credential",
        "-c", "push.followTags=false",
        ...args
      ],
      {
        cwd: workspace,
        env,
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 4 * 1024 * 1024
      }
    );

    return result.stdout;
  };

  const gh = async (...args: string[]) => {
    const result = await execute(
      "/usr/bin/gh",
      args,
      {
        cwd: workspace,
        env,
        encoding: "utf8",
        timeout: 60000,
        maxBuffer: 4 * 1024 * 1024
      }
    );

    return result.stdout;
  };

  const expectedOrigin =
    `https://github.com/${repository}`;

  const origins = [
    expectedOrigin,
    `${expectedOrigin}.git`
  ];

  const root = (
    await git("rev-parse", "--show-toplevel")
  ).trim();

  if (await realpath(root) !== workspace) {
    throw new Error("Invalid repository root");
  }

  const origin = (
    await git("remote", "get-url", "origin")
  ).trim();

  const pushOrigin = (
    await git("remote", "get-url", "--push", "--all", "origin")
  ).trim();

  if (
    !origins.includes(origin) ||
    !origins.includes(pushOrigin)
  ) {
    throw new Error("Repository origin mismatch");
  }

  const head = (
    await git("rev-parse", "HEAD")
  ).trim();

  const branch = (
    await git("branch", "--show-current")
  ).trim();

  if (head !== commit || branch !== repair.branch) {
    throw new Error("Repair commit identity mismatch");
  }

  if ((await git("status", "--porcelain")).trim()) {
    throw new Error("Repair workspace is not clean");
  }

  const ancestry = (
    await git("rev-list", "--parents", "-n", "1", commit)
  ).trim();

  if (
    ancestry !== `${commit} ${verification.baseCommit}`
  ) {
    throw new Error("Repair commit ancestry mismatch");
  }

  const files = await git(
    "diff",
    "--name-only",
    "-z",
    verification.baseCommit,
    commit
  );

  if (files !== `${repair.file}\0`) {
    throw new Error("Unauthorized committed files");
  }

  const diff = await git(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    verification.baseCommit,
    commit,
    "--",
    repair.file
  );

  const hash = createHash("sha256")
    .update(diff)
    .digest("hex");

  if (
    hash !== verification.diffSha256 ||
    diff !== repair.diff
  ) {
    throw new Error("Committed diff verification failed");
  }

  const github = new GitHubClient(
    repository,
    workspace,
    execute
  );

  const repo = await github.getRepository();

  const remoteBase = await github.getBranchRevision("main");

  if (!remoteBase) {
    throw new Error("Remote main is unavailable");
  }

  const remoteRepair = await github.getBranchRevision(
    branch
  );

  const decision = decideRemotePublish({
    repository,
    defaultBranch: repo.defaultBranchRef.name,
    branch,
    baseCommit: verification.baseCommit,
    commit,
    remoteBaseCommit: remoteBase,
    remoteRepairCommit: remoteRepair,
    localVerified: true
  });

  if (decision.action === "push_new_branch") {
    const ref = `refs/heads/${branch}`;

    // Empty expected revision requires a nonexistent ref.
    // An existing branch must not be overwritten.
    await git(
      "push",
      "--no-follow-tags",
      `--force-with-lease=${ref}:`,
      `${expectedOrigin}.git`,
      `${commit}:${ref}`
    );

    console.log("[PUBLISHER] Repair branch pushed");
  } else {
    console.log("[PUBLISHER] Existing repair branch reused");
  }

  const assertRemoteState = async () => {
    if (
      await github.getBranchRevision(branch) !== commit
    ) {
      throw new Error("Remote repair revision mismatch");
    }

    if (
      await github.getBranchRevision("main") !==
      verification.baseCommit
    ) {
      throw new Error("Remote base changed during publishing");
    }
  };

  await assertRemoteState();

  const findExistingPR = async () => {
    const output = await gh(
      "pr", "list",
      "--repo", repository,
      "--head", branch,
      "--base", "main",
      "--state", "all",
      "--limit", "100",
      "--json",
      "number,url,state,isDraft,headRefOid,headRefName,baseRefName,isCrossRepository"
    );

    return JSON.parse(output) as {
      number: number;
      url: string;
      state: string;
      isDraft: boolean;
      headRefOid: string;
      headRefName: string;
      baseRefName: string;
      isCrossRepository: boolean;
    }[];
  };

  let existing = await findExistingPR();

  if (existing.length === 0) {
    await gh(
      "pr", "create",
      "--repo", repository,
      "--base", "main",
      "--head", branch,
      "--draft",
      "--title", "NightGuard: verified SonarQube repair",
      "--body", [
        "Automated NightGuard repair.",
        "",
        "Local verification: PASSED",
        `Repair commit: ${commit}`,
        `Base revision: ${verification.baseCommit}`,
        `Diff SHA-256: ${hash}`,
        "",
        "Remote SonarQube verification: PENDING",
        "Human approval: REQUIRED",
        "Automatic merge: DISABLED"
      ].join("\n")
    );

    existing = await findExistingPR();
  }

  if (existing.length !== 1) {
    throw new Error("Ambiguous pull request state");
  }

  const pr = existing[0];

  if (
    pr.state !== "OPEN" ||
    pr.isDraft !== true ||
    pr.isCrossRepository !== false ||
    pr.headRefOid !== commit ||
    pr.headRefName !== branch ||
    pr.baseRefName !== "main"
  ) {
    throw new Error("Unsafe pull request state");
  }

  await assertRemoteState();

  console.log("[PUBLISHER] Draft PR verified");
  console.log("[PUBLISHER] PR:", pr.url);

  return {
    status: "draft_pr_created",
    repository,
    branch,
    commit,
    baseCommit: verification.baseCommit,
    diffSha256: hash,
    pullRequest: pr.number,
    pullRequestUrl: pr.url,
    published: true,
    draft: true,
    sonarVerification: "pending",
    humanApproval: "pending",
    mergeAllowed: false,
    publishedAt: new Date().toISOString()
  };
}
