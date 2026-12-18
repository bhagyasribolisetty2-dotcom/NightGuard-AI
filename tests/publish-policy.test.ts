import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  assertPublishable,
  type PublishEvidence
} from "../src/agents/publish-policy.js";

function evidence(): PublishEvidence {
  const revision = "a".repeat(40);

  const diff = [
    "diff --git a/src/demo.ts b/src/demo.ts",
    "-export function demo(x = { value: 1 }) {}",
    "+const DEFAULT = { value: 1 };",
    "+export function demo(x = DEFAULT) {}"
  ].join("\n");

  return {
    revisionSafety: {
      verified: true,
      revision
    },

    repair: {
      status: "repaired_pending_verification",
      taskId: "test-task",
      branch: "repair/test-publisher",
      workspace: "/tmp/nightguard-test",
      file: "src/demo.ts",
      diff,

      tools: {
        denials: 0
      },

      permissions: {
        mode: "fail-on-ask",
        auto_approved: 0,
        denied: 0
      }
    },

    verification: {
      status: "local_verification_passed",
      taskId: "test-task",
      branch: "repair/test-publisher",
      workspace: "/tmp/nightguard-test",
      file: "src/demo.ts",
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
}

test("Accepts fully verified repair evidence", () => {
  assert.doesNotThrow(() => {
    assertPublishable(evidence());
  });
});

const rejectedCases: {
  name: string;
  modify: (value: PublishEvidence) => void;
  error: RegExp;
}[] = [
  {
    name: "Rejects unverified revisions",
    modify: e => {
      e.revisionSafety.verified = false;
    },
    error: /Unverified base revision/
  },
  {
    name: "Rejects mismatched revisions",
    modify: e => {
      e.verification.baseCommit = "b".repeat(40);
    },
    error: /Unverified base revision/
  },
  {
    name: "Rejects malformed revisions",
    modify: e => {
      e.revisionSafety.revision = "invalid";
      e.verification.baseCommit = "invalid";
    },
    error: /Unverified base revision/
  },
  {
    name: "Rejects failed Guardian verification",
    modify: e => {
      e.verification.status = "verification_failed";
    },
    error: /has not passed verification/
  },
  {
    name: "Rejects mismatched task evidence",
    modify: e => {
      e.verification.taskId = "different-task";
    },
    error: /Repair evidence mismatch/
  },
  {
    name: "Rejects mismatched workspaces",
    modify: e => {
      e.verification.workspace = "/tmp/other";
    },
    error: /Repair evidence mismatch/
  },
  {
    name: "Rejects publishing directly to main",
    modify: e => {
      e.repair.branch = "main";
      e.verification.branch = "main";
    },
    error: /Unsafe publishing branch/
  },
  {
    name: "Rejects unauthorized file types",
    modify: e => {
      e.repair.file = "package.json";
      e.verification.file = "package.json";
    },
    error: /Invalid repair content/
  },
  {
    name: "Rejects empty repairs",
    modify: e => {
      e.repair.diff = "";
    },
    error: /Invalid repair content/
  },
  {
    name: "Rejects denied tool calls",
    modify: e => {
      e.repair.tools.denials = 1;
    },
    error: /Unresolved repair safety concerns/
  },
  {
    name: "Rejects automatic permission approvals",
    modify: e => {
      e.repair.permissions.auto_approved = 1;
    },
    error: /Unresolved repair safety concerns/
  },
  {
    name: "Rejects denied permissions",
    modify: e => {
      e.repair.permissions.denied = 1;
    },
    error: /Unresolved repair safety concerns/
  },
  {
    name: "Rejects unsafe permission modes",
    modify: e => {
      e.repair.permissions.mode = "allow-and-record";
    },
    error: /Unresolved repair safety concerns/
  },
  {
    name: "Rejects manipulated repair diffs",
    modify: e => {
      e.repair.diff += "\nUnauthorized change";
    },
    error: /Repair diff hash mismatch/
  },
  {
    name: "Rejects failed automated tests",
    modify: e => {
      e.verification.checks[2].passed = false;
    },
    error: /Required verification checks failed/
  },
  {
    name: "Rejects missing verification checks",
    modify: e => {
      e.verification.checks.pop();
    },
    error: /Required verification checks failed/
  },
  {
    name: "Rejects duplicate verification checks",
    modify: e => {
      e.verification.checks[2] = {
        ...e.verification.checks[0]
      };
    },
    error: /Required verification checks failed/
  }
];

for (const scenario of rejectedCases) {
  test(scenario.name, () => {
    const value = evidence();

    scenario.modify(value);

    assert.throws(
      () => assertPublishable(value),
      scenario.error
    );
  });
}
