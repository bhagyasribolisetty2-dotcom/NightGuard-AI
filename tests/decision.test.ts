import { test } from "node:test";
import assert from "node:assert/strict";

import {
  decideNextAction,
  type DecisionEvidence
} from "../src/agents/decision.js";

function cleanEvidence(): DecisionEvidence {
  return {
    totalIssues: 0,
    qualityGate: "OK",
    analysisAvailable: true,
    failedConditions: [],
    repairTasks: []
  };
}

test("Recognizes a clean repository", () => {
  const result = decideNextAction(cleanEvidence());

  assert.equal(result.action, "skip");

  if (result.action === "skip") {
    assert.equal(result.status, "repository_clean");
  }
});

test("Recognizes unavailable analysis", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    qualityGate: "NONE",
    analysisAvailable: false
  });

  assert.equal(result.action, "skip");

  if (result.action === "skip") {
    assert.equal(result.status, "analysis_unavailable");
  }
});

test("Selects a supported repair task", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    totalIssues: 1,
    repairTasks: [{
      id: "test-issue",
      category: "code",
      priority: "medium",
      description: "Extract default parameter constant",
      file: "src/demo.ts",
      line: 1,
      rule: "typescript:S7737",
      requiresReview: true
    }]
  });

  assert.equal(result.action, "repair");

  if (result.action === "repair") {
    assert.equal(result.task.id, "test-issue");
  }
});

test("Routes unsupported issues to human review", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    totalIssues: 1,
    repairTasks: [{
      id: "security-issue",
      category: "security",
      priority: "critical",
      description: "Security vulnerability",
      file: "src/demo.ts",
      line: 1,
      rule: "unsupported-rule",
      requiresReview: true
    }]
  });

  assert.equal(result.action, "skip");

  if (result.action === "skip") {
    assert.equal(result.status, "review_required");
  }
});

test("Does not treat failed coverage as clean", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    qualityGate: "ERROR",
    failedConditions: [{
      status: "ERROR",
      metricKey: "new_coverage",
      comparator: "LT",
      actualValue: "67",
      errorThreshold: "80"
    }]
  });

  assert.equal(result.action, "skip");

  if (result.action === "skip") {
    assert.equal(result.status, "review_required");
  }
});

test("Rejects unsafe repair file paths", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    totalIssues: 1,
    repairTasks: [{
      id: "unsafe-task",
      category: "code",
      priority: "high",
      description: "Unsafe repair",
      file: "../outside.ts",
      line: 1,
      rule: "typescript:S7737",
      requiresReview: true
    }]
  });

  assert.equal(result.action, "skip");
});

test("Rejects invalid repair line numbers", () => {
  const result = decideNextAction({
    ...cleanEvidence(),
    totalIssues: 1,
    repairTasks: [{
      id: "invalid-line",
      category: "code",
      priority: "medium",
      description: "Invalid line",
      file: "src/demo.ts",
      line: 0,
      rule: "typescript:S7737",
      requiresReview: true
    }]
  });

  assert.equal(result.action, "skip");
});
