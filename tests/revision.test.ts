import { test } from "node:test";
import assert from "node:assert/strict";

import {
  verifyRevision
} from "../src/agents/revision.js";

const sha = "a".repeat(40);

const analysis = {
  key: "analysis-001",
  revision: sha,
  date: "2026-12-18T17:04:15Z"
};

test("Accepts matching analyzed and local revisions", () => {
  assert.equal(
    verifyRevision(analysis, analysis, sha).verified,
    true
  );
});

test("Blocks a mismatched workspace revision", () => {
  assert.equal(
    verifyRevision(
      analysis,
      analysis,
      "b".repeat(40)
    ).verified,
    false
  );
});

test("Blocks missing analysis metadata", () => {
  assert.equal(
    verifyRevision(null, analysis, sha).verified,
    false
  );

  assert.equal(
    verifyRevision(analysis, null, sha).verified,
    false
  );
});

test("Blocks analysis changes during investigation", () => {
  assert.equal(
    verifyRevision(
      analysis,
      { ...analysis, key: "analysis-002" },
      sha
    ).verified,
    false
  );
});

test("Blocks changed analyzed revisions", () => {
  assert.equal(
    verifyRevision(
      analysis,
      { ...analysis, revision: "b".repeat(40) },
      sha
    ).verified,
    false
  );
});

test("Rejects malformed commit revisions", () => {
  const invalid = {
    ...analysis,
    revision: "invalid"
  };

  assert.equal(
    verifyRevision(invalid, invalid, "invalid").verified,
    false
  );
});
