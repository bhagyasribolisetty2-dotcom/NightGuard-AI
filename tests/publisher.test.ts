import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

import {
  verifyPublishingWorkspace
} from "../src/agents/publisher.js";

import type {
  PublishEvidence
} from "../src/agents/publish-policy.js";

function fixture(t: {
  after: (fn: () => void) => void
}) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "nightguard-publisher-"))
  );

  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const repository = "test-owner/test-repo";
  const branch = "repair/publisher-test";
  const file = "src/demo.ts";

  const git = (...args: string[]) =>
    execFileSync("/usr/bin/git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });

  mkdirSync(join(root, "src"));

  writeFileSync(
    join(root, file),
    "export const value = 1;\n"
  );

  git("init", "-b", branch);
  git("config", "user.name", "Publisher Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", "/dev/null");

  git("remote", "add", "origin",
    `https://github.com/${repository}.git`
  );

  git("add", "--", file);
  git("commit", "-m", "Test fixture");

  const revision = git("rev-parse", "HEAD").trim();

  writeFileSync(
    join(root, file),
    "export const value = 2;\n"
  );

  const diff = git("diff", "--", file);

  const evidence: PublishEvidence = {
    revisionSafety: {
      verified: true,
      revision
    },
    repair: {
      status: "repaired_pending_verification",
      taskId: "publisher-test",
      branch,
      workspace: root,
      file,
      diff,
      tools: { denials: 0 },
      permissions: {
        mode: "fail-on-ask",
        auto_approved: 0,
        denied: 0
      }
    },
    verification: {
      status: "local_verification_passed",
      taskId: "publisher-test",
      branch,
      workspace: root,
      file,
      baseCommit: revision,
      diffSha256: createHash("sha256")
        .update(diff)
        .digest("hex"),
      checks: [
        {
          name: "Dependency installation",
          passed: true
        },
        {
          name: "TypeScript validation",
          passed: true
        },
        {
          name: "Automated tests",
          passed: true
        }
      ]
    }
  };

  return {
    root, repository, evidence, git, revision, file
  };
}

test("Publisher accepts verified workspace", async t => {
  const f = fixture(t);

  const result = await verifyPublishingWorkspace(
    f.evidence,
    f.repository
  );

  assert.equal(result.status, "ready_for_commit");
  assert.equal(result.published, false);
  assert.equal(result.mergeAllowed, false);

  assert.equal(
    f.git("rev-parse", "HEAD").trim(),
    f.revision
  );
});

test("Publisher rejects incorrect origin", async t => {
  const f = fixture(t);

  f.git("remote", "set-url", "origin",
    "https://github.com/other/repo.git"
  );

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Repository origin mismatch/
  );
});

test("Publisher rejects incorrect push origin", async t => {
  const f = fixture(t);

  f.git("remote", "set-url", "--push", "origin",
    "https://github.com/other/repo.git"
  );

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Repository origin mismatch/
  );
});

test("Publisher rejects changed branch", async t => {
  const f = fixture(t);

  f.git("switch", "-c", "repair/other");

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Repair branch mismatch/
  );
});

test("Publisher rejects changed revision", async t => {
  const f = fixture(t);

  f.git("commit", "--allow-empty", "-m", "Changed HEAD");

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Workspace revision changed/
  );
});

test("Publisher rejects additional files", async t => {
  const f = fixture(t);

  writeFileSync(join(f.root, "unexpected.txt"), "unsafe");

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Unexpected workspace changes/
  );
});

test("Publisher rejects staged changes", async t => {
  const f = fixture(t);

  f.git("add", "--", f.file);

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Unexpected workspace changes/
  );
});

test("Publisher rejects modified repair diff", async t => {
  const f = fixture(t);

  writeFileSync(
    join(f.root, f.file),
    "export const value = 999;\n"
  );

  await assert.rejects(
    verifyPublishingWorkspace(f.evidence, f.repository),
    /Workspace diff changed/
  );
});

test("Publisher creates one verified repair commit", async t => {
  const { createVerifiedCommit } = await import(
    "../src/agents/commit-repair.js"
  );

  const f = fixture(t);

  const result = await createVerifiedCommit(
    f.evidence,
    f.repository
  );

  assert.equal(
    result.status,
    "committed_pending_push"
  );

  assert.equal(result.published, false);
  assert.equal(result.mergeAllowed, false);

  assert.notEqual(result.commit, f.revision);

  assert.equal(
    f.git("rev-parse", "HEAD").trim(),
    result.commit
  );

  assert.equal(
    f.git("rev-parse", "HEAD^").trim(),
    f.revision
  );

  assert.equal(
    f.git("diff", "--name-only", f.revision, "HEAD").trim(),
    f.file
  );

  assert.equal(
    result.committedDiffSha256,
    f.evidence.verification.diffSha256
  );

  assert.equal(
    f.git("status", "--porcelain").trim(),
    ""
  );
});

test("Commit creation rejects unverified repairs", async t => {
  const { createVerifiedCommit } = await import(
    "../src/agents/commit-repair.js"
  );

  const f = fixture(t);

  f.evidence.verification.status = "verification_failed";

  await assert.rejects(
    createVerifiedCommit(f.evidence, f.repository),
    /has not passed verification/
  );

  assert.equal(
    f.git("rev-parse", "HEAD").trim(),
    f.revision
  );
});

test("Commit creation rejects unexpected files", async t => {
  const { createVerifiedCommit } = await import(
    "../src/agents/commit-repair.js"
  );

  const f = fixture(t);

  writeFileSync(
    join(f.root, "unauthorized.txt"),
    "Unexpected file"
  );

  await assert.rejects(
    createVerifiedCommit(f.evidence, f.repository),
    /Unexpected workspace changes/
  );

  assert.equal(
    f.git("rev-parse", "HEAD").trim(),
    f.revision
  );
});

test("Commit creation rejects duplicate execution", async t => {
  const { createVerifiedCommit } = await import(
    "../src/agents/commit-repair.js"
  );

  const f = fixture(t);

  const first = await createVerifiedCommit(
    f.evidence,
    f.repository
  );

  await assert.rejects(
    createVerifiedCommit(f.evidence, f.repository),
    /Workspace revision changed/
  );

  assert.equal(
    f.git("rev-parse", "HEAD").trim(),
    first.commit
  );
});

async function remoteFixture(t: {
  after: (fn: () => void) => void
}) {
  const f = fixture(t);

  const { createVerifiedCommit } = await import(
    "../src/agents/commit-repair.js"
  );

  const { publishVerifiedRepair } = await import(
    "../src/agents/remote-publisher.js"
  );

  const committed = await createVerifiedCommit(
    f.evidence,
    f.repository
  );

  const previousEnable =
    process.env.NIGHTGUARD_ENABLE_PUBLISH;

  const previousRepo =
    process.env.NIGHTGUARD_GITHUB_REPO;

  process.env.NIGHTGUARD_ENABLE_PUBLISH = "1";
  process.env.NIGHTGUARD_GITHUB_REPO = f.repository;

  t.after(() => {
    if (previousEnable === undefined) {
      delete process.env.NIGHTGUARD_ENABLE_PUBLISH;
    } else {
      process.env.NIGHTGUARD_ENABLE_PUBLISH =
        previousEnable;
    }

    if (previousRepo === undefined) {
      delete process.env.NIGHTGUARD_GITHUB_REPO;
    } else {
      process.env.NIGHTGUARD_GITHUB_REPO =
        previousRepo;
    }
  });

  const branch = f.evidence.repair.branch;

  const draftPR = {
    number: 42,
    url: `https://github.com/${f.repository}/pull/42`,
    state: "OPEN",
    isDraft: true,
    isCrossRepository: false,
    headRefOid: committed.commit,
    headRefName: branch,
    baseRefName: "main"
  };

  const state = {
    remoteBase: f.revision,
    remoteRepair: null as string | null,
    prs: [] as typeof draftPR[],
    pushes: 0,
    creations: 0,
    changeBaseAfterPush: false,
    losePushResponse: false,
    losePRResponse: false
  };

  const execute: import(
    "../src/agents/remote-publisher.js"
  ).CommandExecutor = async (command, args, options) => {
    assert.equal(options.cwd, f.root);

    const json = (value: unknown) => ({
      stdout: JSON.stringify(value)
    });

    if (command === "/usr/bin/git") {
      if (args.includes("push")) {
        assert.ok(args.includes(
          `--force-with-lease=refs/heads/${branch}:`
        ));

        assert.ok(args.includes(
          `https://github.com/${f.repository}.git`
        ));

        assert.ok(args.includes(
          `${committed.commit}:refs/heads/${branch}`
        ));

        assert.equal(state.remoteRepair, null);

        state.pushes++;
        state.remoteRepair = committed.commit;

        if (state.changeBaseAfterPush) {
          state.remoteBase = "c".repeat(40);
        }

        if (state.losePushResponse) {
          state.losePushResponse = false;
          throw new Error("Simulated lost push response");
        }

        return { stdout: "Simulated push" };
      }

      const allowed = [
        "rev-parse",
        "remote",
        "branch",
        "status",
        "rev-list",
        "diff"
      ];

      let index = 0;

      while (args[index] === "-c") {
        index += 2;
      }

      assert.ok(allowed.includes(args[index]));

      return {
        stdout: execFileSync(command, args, {
          cwd: options.cwd,
          env: options.env,
          encoding: "utf8",
          timeout: options.timeout,
          stdio: ["ignore", "pipe", "pipe"]
        })
      };
    }

    assert.equal(command, "/usr/bin/gh");

    if (args[0] === "repo" && args[1] === "view") {
      return json({
        nameWithOwner: f.repository,
        defaultBranchRef: { name: "main" },
        viewerPermission: "ADMIN"
      });
    }

    if (args[0] === "api") {
      const prefix =
        `repos/${f.repository}/git/ref/heads/`;

      const endpoint = args.find(
        value => value.startsWith(prefix)
      );

      assert.ok(endpoint);

      const requestedBranch =
        endpoint.slice(prefix.length);

      assert.ok(
        requestedBranch === "main" ||
        requestedBranch === branch
      );

      const revision = requestedBranch === "main"
        ? state.remoteBase
        : state.remoteRepair;

      if (revision === null) {
        throw Object.assign(
          new Error("Missing branch"),
          { code: 1, stderr: "HTTP 404" }
        );
      }

      return json({
        ref: `refs/heads/${requestedBranch}`,
        object: {
          type: "commit",
          sha: revision
        }
      });
    }

    if (args[0] === "pr" && args[1] === "list") {
      return json(state.prs);
    }

    if (args[0] === "pr" && args[1] === "create") {
      assert.ok(args.includes("--draft"));
      assert.equal(
        args[args.indexOf("--base") + 1],
        "main"
      );

      assert.equal(
        args[args.indexOf("--head") + 1],
        branch
      );

      assert.equal(state.remoteRepair, committed.commit);

      state.creations++;
      state.prs = [{ ...draftPR }];

      if (state.losePRResponse) {
        state.losePRResponse = false;
        throw new Error("Simulated lost PR response");
      }

      return { stdout: draftPR.url };
    }

    throw new Error("Unexpected simulated command");
  };

  const publish = () => publishVerifiedRepair(
    f.evidence,
    f.repository,
    committed.commit,
    execute
  );

  return {
    ...f,
    committed,
    state,
    draftPR,
    publish
  };
}

test("Remote publisher pushes and creates draft PR", async t => {
  const f = await remoteFixture(t);

  const result = await f.publish();

  assert.equal(result.status, "draft_pr_created");
  assert.equal(result.pullRequest, 42);
  assert.equal(result.published, true);
  assert.equal(result.draft, true);
  assert.equal(result.mergeAllowed, false);
  assert.equal(result.humanApproval, "pending");
  assert.equal(result.sonarVerification, "pending");

  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.creations, 1);
});

test("Remote publisher prevents duplicate pushes and PRs", async t => {
  const f = await remoteFixture(t);

  await f.publish();
  await f.publish();

  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.creations, 1);
});

test("Remote publisher rejects conflicting remote branch", async t => {
  const f = await remoteFixture(t);

  f.state.remoteRepair = "c".repeat(40);

  await assert.rejects(
    f.publish(),
    /Remote repair branch conflict/
  );

  assert.equal(f.state.pushes, 0);
  assert.equal(f.state.creations, 0);
});

test("Remote publisher rejects stale main revision", async t => {
  const f = await remoteFixture(t);

  f.state.remoteBase = "c".repeat(40);

  await assert.rejects(
    f.publish(),
    /Remote base revision changed/
  );

  assert.equal(f.state.pushes, 0);
  assert.equal(f.state.creations, 0);
});

test("Remote publisher stops when main changes after push", async t => {
  const f = await remoteFixture(t);

  f.state.changeBaseAfterPush = true;

  await assert.rejects(
    f.publish(),
    /Remote base changed during publishing/
  );

  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.creations, 0);
});

test("Remote publisher rejects non-draft PR", async t => {
  const f = await remoteFixture(t);

  f.state.remoteRepair = f.committed.commit;

  f.state.prs = [{
    ...f.draftPR,
    isDraft: false
  }];

  await assert.rejects(
    f.publish(),
    /Unsafe pull request state/
  );

  assert.equal(f.state.creations, 0);
});

test("Remote publisher rejects incorrect PR revision", async t => {
  const f = await remoteFixture(t);

  f.state.remoteRepair = f.committed.commit;

  f.state.prs = [{
    ...f.draftPR,
    headRefOid: "c".repeat(40)
  }];

  await assert.rejects(
    f.publish(),
    /Unsafe pull request state/
  );
});

test("Remote publisher rejects cross-repository PR", async t => {
  const f = await remoteFixture(t);

  f.state.remoteRepair = f.committed.commit;

  f.state.prs = [{
    ...f.draftPR,
    isCrossRepository: true
  }];

  await assert.rejects(
    f.publish(),
    /Unsafe pull request state/
  );
});

test("Remote publisher rejects ambiguous PR state", async t => {
  const f = await remoteFixture(t);

  f.state.remoteRepair = f.committed.commit;

  f.state.prs = [
    f.draftPR,
    { ...f.draftPR, number: 43 }
  ];

  await assert.rejects(
    f.publish(),
    /Ambiguous pull request state/
  );
});

test("Remote publisher rejects dirty committed workspace", async t => {
  const f = await remoteFixture(t);

  writeFileSync(
    join(f.root, "unexpected.txt"),
    "Unauthorized modification"
  );

  await assert.rejects(
    f.publish(),
    /Repair workspace is not clean/
  );

  assert.equal(f.state.pushes, 0);
});

test("Remote publisher reconciles a lost push response", async t => {
  const f = await remoteFixture(t);

  f.state.losePushResponse = true;

  await assert.rejects(
    f.publish(),
    /Simulated lost push response/
  );

  const result = await f.publish();

  assert.equal(result.status, "draft_pr_created");
  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.creations, 1);
});

test("Remote publisher reconciles a lost PR response", async t => {
  const f = await remoteFixture(t);

  f.state.losePRResponse = true;

  await assert.rejects(
    f.publish(),
    /Simulated lost PR response/
  );

  const result = await f.publish();

  assert.equal(result.pullRequest, 42);
  assert.equal(f.state.pushes, 1);
  assert.equal(f.state.creations, 1);
});
