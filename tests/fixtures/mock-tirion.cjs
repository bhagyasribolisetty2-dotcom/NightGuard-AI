#!/usr/bin/env node

const assert = require("node:assert/strict");

const args = process.argv.slice(2);

function value(flag) {
  return args[args.indexOf(flag) + 1];
}

const mode = value("--mode");

assert.ok(["ask", "build"].includes(mode));

assert.equal(
  value("--shell-sandbox"),
  "required"
);

assert.equal(
  value("--prompt-permission-mode"),
  "fail-on-ask"
);

assert.equal(process.env.SONAR_TOKEN, undefined);

if (mode === "ask") {
  assert.equal(value("--access"), "manual");
  assert.equal(value("--deny-tool"), "*");
} else {
  assert.equal(value("--access"), "workspace");
  assert.ok(args.includes("apply_patch"));
  assert.ok(args.includes("write_file"));
}

console.log(JSON.stringify({
  schema_version: 1,
  session_id: "controlled-test-session",
  outcome: { status: "completed" },
  exit_code: 0,
  exit_classification: "success",
  final_text: "NIGHTGUARD_BACKEND_CONNECTED",
  effective_model: "mock-test-model",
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
  approval_bypass: false,
  usage: {
    turn: {
      estimated_usd_micros: 0
    }
  }
}));
