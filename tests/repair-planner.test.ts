import { test } from "node:test";
import assert from "node:assert/strict";

import { createRepairTasks } from
  "../src/agents/repair-planner.js";

import type {
  SonarIssue,
  QualityGateCondition
} from "../src/types/issue.js";

const securityIssue: SonarIssue = {
  key: "security-001",
  rule: "githubactions:S7637",
  severity: "MAJOR",
  component: "demo:.github/workflows/build.yml",
  project: "demo",
  line: 48,
  message: "Use full commit SHA hash",
  type: "VULNERABILITY",
  impacts: [
    {
      softwareQuality: "SECURITY",
      severity: "HIGH"
    }
  ]
};

test("Classifies high-priority security issues", () => {
  const tasks = createRepairTasks(
    [securityIssue],
    []
  );

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].category, "security");
  assert.equal(tasks[0].priority, "high");
  assert.equal(tasks[0].requiresReview, true);
  assert.equal(
    tasks[0].file,
    ".github/workflows/build.yml"
  );
});

test("Creates a coverage repair task", () => {
  const conditions: QualityGateCondition[] = [{
    status: "ERROR",
    metricKey: "new_coverage",
    comparator: "LT",
    errorThreshold: "80",
    actualValue: "0"
  }];

  const tasks = createRepairTasks([], conditions);

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].category, "coverage");
  assert.equal(tasks[0].requiredValue, "80");
});

test("Creates a duplication repair task", () => {
  const tasks = createRepairTasks([], [{
    status: "ERROR",
    metricKey: "new_duplicated_lines_density",
    comparator: "GT",
    errorThreshold: "3",
    actualValue: "33.8"
  }]);

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].category, "duplication");
});

test("Avoids duplicate security tasks", () => {
  const tasks = createRepairTasks(
    [securityIssue],
    [{
      status: "ERROR",
      metricKey: "new_security_rating",
      comparator: "GT",
      errorThreshold: "1",
      actualValue: "3"
    }]
  );

  assert.equal(tasks.length, 1);
});

test("Ignores passing quality conditions", () => {
  const tasks = createRepairTasks([], [{
    status: "OK",
    metricKey: "new_reliability_rating",
    comparator: "GT",
    errorThreshold: "1",
    actualValue: "1"
  }]);

  assert.equal(tasks.length, 0);
});

test("Returns no tasks for clean analysis", () => {
  assert.deepEqual(createRepairTasks([], []), []);
});
