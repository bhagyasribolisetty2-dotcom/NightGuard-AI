import test from "node:test";
import assert from "node:assert/strict";

import {
  GitHubClient,
  type CommandExecutor
} from "../src/integrations/github.js";

const repository = "test-owner/test-repo";
const revision = "a".repeat(40);

function client(response: unknown) {
  const execute: CommandExecutor = async (
    command,
    args
  ) => {
    assert.equal(command, "/usr/bin/gh");
    assert.ok(args.length > 0);

    return {
      stdout: JSON.stringify(response)
    };
  };

  return new GitHubClient(
    repository,
    process.cwd(),
    execute
  );
}

test("GitHub rejects invalid repository names", () => {
  assert.throws(
    () => new GitHubClient("invalid repo", process.cwd()),
    /Invalid GitHub repository/
  );
});

test("GitHub retrieves repository identity", async () => {
  const github = client({
    nameWithOwner: repository,
    defaultBranchRef: { name: "main" },
    viewerPermission: "ADMIN"
  });

  const result = await github.getRepository();

  assert.equal(result.nameWithOwner, repository);
  assert.equal(result.defaultBranchRef.name, "main");
});

test("GitHub rejects repository identity mismatch", async () => {
  const github = client({
    nameWithOwner: "other/repository"
  });

  await assert.rejects(
    github.getRepository(),
    /Repository identity mismatch/
  );
});

test("GitHub retrieves exact branch revision", async () => {
  const github = client({
    ref: "refs/heads/main",
    object: {
      type: "commit",
      sha: revision
    }
  });

  assert.equal(
    await github.getBranchRevision("main"),
    revision
  );
});

test("GitHub rejects invalid branch names", async () => {
  await assert.rejects(
    client({}).getBranchRevision("invalid/branch"),
    /Invalid remote branch/
  );
});

test("GitHub rejects mismatched branch responses", async () => {
  const github = client({
    ref: "refs/heads/other",
    object: {
      type: "commit",
      sha: revision
    }
  });

  await assert.rejects(
    github.getBranchRevision("main"),
    /Remote revision lookup failed/
  );
});

test("GitHub rejects malformed revision responses", async () => {
  const github = client({
    ref: "refs/heads/main",
    object: {
      type: "commit",
      sha: "invalid"
    }
  });

  await assert.rejects(
    github.getBranchRevision("main"),
    /Remote revision lookup failed/
  );
});

test("GitHub handles missing remote branches", async () => {
  const execute: CommandExecutor = async () => {
    throw Object.assign(
      new Error("Not found"),
      {
        code: 1,
        stderr: "HTTP 404"
      }
    );
  };

  const github = new GitHubClient(
    repository,
    process.cwd(),
    execute
  );

  assert.equal(
    await github.getBranchRevision("repair/missing"),
    null
  );
});

test("GitHub does not confuse API failures with missing branches", async () => {
  const execute: CommandExecutor = async () => {
    throw Object.assign(
      new Error("Unauthorized"),
      {
        code: 1,
        stderr: "HTTP 401"
      }
    );
  };

  const github = new GitHubClient(
    repository,
    process.cwd(),
    execute
  );

  await assert.rejects(
    github.getBranchRevision("main"),
    /Remote revision lookup failed/
  );
});

test("GitHub retrieves pull request information", async () => {
  const github = client({
    number: 2,
    state: "OPEN",
    isDraft: true,
    headRefOid: revision,
    headRefName: "repair/test",
    baseRefName: "main"
  });

  const result = await github.getPullRequest(2);

  assert.equal(result.number, 2);
  assert.equal(result.isDraft, true);
  assert.equal(result.headRefOid, revision);
});

test("GitHub rejects invalid pull request numbers", async () => {
  await assert.rejects(
    client({}).getPullRequest(0),
    /Invalid pull request number/
  );
});

test("GitHub retrieves workflow runs for exact revision", async () => {
  const response = {
    total_count: 1,
    workflow_runs: [{ head_sha: revision }]
  };

  const execute: CommandExecutor = async (command, args) => {
    assert.equal(command, "/usr/bin/gh");
    assert.deepEqual(args, [
      "api", "--method", "GET",
      `repos/${repository}/actions/workflows/build.yml/runs?event=pull_request&head_sha=${revision}&per_page=100`
    ]);

    return { stdout: JSON.stringify(response) };
  };

  const github = new GitHubClient(
    repository, process.cwd(), execute
  );

  assert.deepEqual(
    await github.getVerificationRuns(revision),
    response
  );
});

test("GitHub retrieves commit checks for exact revision", async () => {
  const response = {
    total_count: 0,
    check_runs: []
  };

  const execute: CommandExecutor = async (command, args) => {
    assert.equal(command, "/usr/bin/gh");
    assert.deepEqual(args, [
      "api", "--method", "GET",
      `repos/${repository}/commits/${revision}/check-runs?filter=latest&per_page=100`
    ]);

    return { stdout: JSON.stringify(response) };
  };

  const github = new GitHubClient(
    repository, process.cwd(), execute
  );

  assert.deepEqual(
    await github.getCommitChecks(revision),
    response
  );
});

test("GitHub rejects invalid workflow revision", async () => {
  await assert.rejects(
    client({}).getVerificationRuns("invalid"),
    /Invalid workflow revision/
  );
});

test("GitHub rejects invalid check revision", async () => {
  await assert.rejects(
    client({}).getCommitChecks("invalid"),
    /Invalid check revision/
  );
});

test("GitHub propagates workflow API failures", async () => {
  const execute: CommandExecutor = async () => {
    throw new Error("Controlled API failure");
  };

  const github = new GitHubClient(
    repository, process.cwd(), execute
  );

  await assert.rejects(
    github.getVerificationRuns(revision),
    /Controlled API failure/
  );
});
