import test from "node:test";
import assert from "node:assert/strict";

import {
  publishVerifiedRepair
} from "../src/agents/remote-publisher.js";

import type {
  PublishEvidence
} from "../src/agents/publish-policy.js";

const repository =
  "bhagyasribolisetty2-dotcom/NightGuard-AI";

test("Remote publishing is disabled by default", async () => {
  const previous = process.env.NIGHTGUARD_ENABLE_PUBLISH;

  delete process.env.NIGHTGUARD_ENABLE_PUBLISH;

  try {
    await assert.rejects(
      publishVerifiedRepair(
        {} as PublishEvidence,
        repository,
        "a".repeat(40)
      ),
      /Remote publishing is disabled/
    );
  } finally {
    if (previous === undefined) {
      delete process.env.NIGHTGUARD_ENABLE_PUBLISH;
    } else {
      process.env.NIGHTGUARD_ENABLE_PUBLISH = previous;
    }
  }
});

test("Remote publisher rejects unverified evidence", async () => {
  const previous = process.env.NIGHTGUARD_ENABLE_PUBLISH;

  process.env.NIGHTGUARD_ENABLE_PUBLISH = "1";

  try {
    const evidence = {
      revisionSafety: {
        verified: false
      }
    } as PublishEvidence;

    await assert.rejects(
      publishVerifiedRepair(
        evidence,
        repository,
        "a".repeat(40)
      ),
      /Unverified base revision/
    );
  } finally {
    if (previous === undefined) {
      delete process.env.NIGHTGUARD_ENABLE_PUBLISH;
    } else {
      process.env.NIGHTGUARD_ENABLE_PUBLISH = previous;
    }
  }
});
