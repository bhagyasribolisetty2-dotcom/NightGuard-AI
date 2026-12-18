import test from "node:test";
import assert from "node:assert/strict";
import {
  parseTirionResult
} from "../src/integrations/tirion.js";

function validResult() {
  return {
    schema_version: 1,
    session_id: "test-session",
    outcome: { status: "completed" },
    exit_code: 0,
    exit_classification: "success",
    final_text: "Test completed",
    tools: {
      calls: 0,
      successes: 0,
      errors: 0,
      denials: 0
    },
    permissions: {
      mode: "fail-on-ask",
      auto_approved: 0,
      denied: 0
    },
    sandbox_degraded: false,
    approval_bypass: false
  };
}

test("Accepts safe Tirion response", () => {
  const result = parseTirionResult(
    JSON.stringify(validResult())
  );
  assert.equal(result.exit_code, 0);
});

test("Rejects sandbox degradation", () => {
  const r = validResult();
  r.sandbox_degraded = true;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r)),
    /Sandbox degradation/
  );
});

test("Rejects approval bypass", () => {
  const r = validResult();
  r.approval_bypass = true;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r)),
    /Approval bypass/
  );
});

test("Rejects automatic permission approvals", () => {
  const r = validResult();
  r.permissions.auto_approved = 1;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r)),
    /Automatic approvals/
  );
});

test("Rejects denied permissions", () => {
  const r = validResult();
  r.permissions.denied = 1;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r)),
    /Permission denials/
  );
});

test("Rejects denied tools", () => {
  const r = validResult();
  r.tools.denials = 1;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r), "build"),
    /Tool denials/
  );
});

test("Rejects tool calls in ask mode", () => {
  const r = validResult();
  r.tools.calls = 1;

  assert.throws(
    () => parseTirionResult(JSON.stringify(r)),
    /Unexpected tool calls/
  );
});

test("Accepts successful restricted repair response", () => {
  const r = validResult();
  r.tools.calls = 3;
  r.tools.successes = 2;
  r.tools.errors = 1;

  const result = parseTirionResult(
    JSON.stringify(r),
    "build"
  );

  assert.equal(result.tools.successes, 2);
});
