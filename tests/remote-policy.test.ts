import test from "node:test";
import assert from "node:assert/strict";

import {
  decideRemotePublish,
  type RemotePublishEvidence
} from "../src/agents/remote-policy.js";

function evidence(): RemotePublishEvidence {
  return {
    repository: "test-owner/test-repo",
    defaultBranch: "main",
    branch: "repair/nightguard-test",
    baseCommit: "a".repeat(40),
    commit: "b".repeat(40),
    remoteBaseCommit: "a".repeat(40),
    remoteRepairCommit: null,
    localVerified: true
  };
}

test("Allows publishing a new verified branch", () => {
  const result = decideRemotePublish(evidence());

  assert.equal(result.action, "push_new_branch");
  assert.equal(result.draft, true);
  assert.equal(result.mergeAllowed, false);
});

test("Reuses an identical remote repair commit", () => {
  const value = evidence();
  value.remoteRepairCommit = value.commit;

  assert.equal(
    decideRemotePublish(value).action,
    "reuse_existing_branch"
  );
});

test("Rejects a conflicting remote branch", () => {
  const value = evidence();
  value.remoteRepairCommit = "c".repeat(40);

  assert.throws(
    () => decideRemotePublish(value),
    /Remote repair branch conflict/
  );
});

test("Rejects a changed remote base", () => {
  const value = evidence();
  value.remoteBaseCommit = "c".repeat(40);

  assert.throws(
    () => decideRemotePublish(value),
    /Remote base revision changed/
  );
});

test("Rejects direct publishing to main", () => {
  const value = evidence();
  value.branch = "main";

  assert.throws(
    () => decideRemotePublish(value),
    /Unsafe remote branch/
  );
});

test("Rejects unverified local repairs", () => {
  const value = evidence();
  value.localVerified = false;

  assert.throws(
    () => decideRemotePublish(value),
    /Local verification required/
  );
});

test("Rejects malformed commit revisions", () => {
  const value = evidence();
  value.commit = "invalid";

  assert.throws(
    () => decideRemotePublish(value),
    /Invalid commit revision/
  );
});

test("Rejects commits identical to the base", () => {
  const value = evidence();
  value.commit = value.baseCommit;

  assert.throws(
    () => decideRemotePublish(value),
    /Invalid commit revision/
  );
});

test("Rejects invalid repository identities", () => {
  const value = evidence();
  value.repository = "invalid repository";

  assert.throws(
    () => decideRemotePublish(value),
    /Invalid repository identity/
  );
});

test("Rejects unsupported default branches", () => {
  const value = evidence();
  value.defaultBranch = "develop";

  assert.throws(
    () => decideRemotePublish(value),
    /Unsafe remote branch/
  );
});
