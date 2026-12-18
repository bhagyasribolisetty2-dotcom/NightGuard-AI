import {
  createOmega,
  createWorkflowCheckpointer,
  FileWorkflowRunStore,
  FileOmegaDurableTaskJournalStore,
  ToolRegistry,
  jsonObjectSchema,
  tool,
  type JsonObject
} from "@future-agi/omega-core";

import { createNightGuardTools } from "./supervisor-tools.js";
import { runScout } from "./agents/scout.js";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const runId = `nightguard-${randomUUID()}`;

await mkdir(".omega/nightguard", {
  recursive: true,
  mode: 0o700
});

await mkdir("reports", {
  recursive: true,
  mode: 0o700
});

const tools = new ToolRegistry();

tools.register(
  tool({
    name: "nightguard_scout",

    description:
      "Detect SonarQube issues and generate repair tasks.",

    inputSchema: jsonObjectSchema({}, {
      additionalProperties: false
    }),

    annotations: {
      title: "NightGuard Scout",
      readOnly: true,
      destructive: false,
      idempotent: true,
      risk: "low",
      approval: {
        mode: "never",
        reason: "Read-only SonarQube analysis"
      }
    },

    async execute() {
      console.log("[SUPERVISOR] Activating Scout");

      const report = await runScout({
        kind: "pullRequest",
        id: "1"
      });

      console.log(
        "[SUPERVISOR] Detected issues:",
        report.totalIssues
      );

      return JSON.parse(
        JSON.stringify(report)
      ) as JsonObject;
    }
  })
);

const workspace = process.env.NIGHTGUARD_REPAIR_WORKSPACE;

if (!workspace) {
  throw new Error("Missing NIGHTGUARD_REPAIR_WORKSPACE");
}

for (const agentTool of createNightGuardTools(workspace)) {
  tools.register(agentTool);
}

const journal = {
  store: new FileOmegaDurableTaskJournalStore(
    `.omega/nightguard/${runId}-journal.json`
  ),
  runId,
  epochId: "nightshift"
};

const app = createOmega({
  tools,
  journal
});

const store = new FileWorkflowRunStore(
  `.omega/nightguard/${runId}.json`
);

const checkpointer = createWorkflowCheckpointer({
  store,
  durability: "sync",
  maxCheckpoints: 30
});

const workflow = {
  id: "nightguard-pipeline-v2",
  name: "NightGuard Supervisor V1",
  entryNodeIds: ["input"],
  outputNodeId: "final",

  nodes: [
    {
      id: "input",
      kind: "input",
      label: "Start Night Shift"
    },
    {
      id: "scout",
      kind: "tool",
      label: "Scout Agent",
      config: {
        tool: "nightguard_scout",
        arguments: {}
      }
    },
    {
      id: "surgeon",
      kind: "tool",
      label: "Surgeon Agent",
      config: {
        tool: "nightguard_surgeon",
        inputFrom: "nodes.scout.content"
      }
    },
    {
      id: "guardian",
      kind: "tool",
      label: "Guardian Agent",
      config: {
        tool: "nightguard_guardian",
        inputFrom: "nodes.surgeon.content"
      }
    },
    {
      id: "reporter",
      kind: "tool",
      label: "Reporter Agent",
      config: {
        tool: "nightguard_reporter",
        inputFrom: "nodes.guardian.content"
      }
    },
    {
      id: "final",
      kind: "output",
      label: "Scout Evidence",
      config: {
        inputFrom: "nodes.reporter.content"
      }
    }
  ],

  edges: [
    {
      id: "input-scout",
      source: "input",
      target: "scout",
      kind: "next"
    },
    {
      id: "scout-surgeon",
      source: "scout",
      target: "surgeon",
      kind: "next"
    },
    {
      id: "surgeon-guardian",
      source: "surgeon",
      target: "guardian",
      kind: "next"
    },
    {
      id: "guardian-reporter",
      source: "guardian",
      target: "reporter",
      kind: "next"
    },
    {
      id: "reporter-final",
      source: "reporter",
      target: "final",
      kind: "next"
    }
  ]
};

console.log("================================");
console.log("     NIGHTGUARD AI SUPERVISOR");
console.log("================================");
console.log("[OMEGA] Run ID:", runId);
console.log("[OMEGA] Started:", new Date().toISOString());

const result = await app.runWorkflow(
  workflow as Parameters<typeof app.runWorkflow>[0],
  "Start NightGuard repository analysis",
  {
    threadId: runId,
    checkpointer
  }
);

const reportPath = `reports/${runId}.json`;

await writeFile(
  reportPath,
  JSON.stringify(result, null, 2),
  { mode: 0o600 }
);

console.log("[OMEGA] Status:", result.status);

for (const step of result.steps) {
  console.log(
    "[OMEGA] Step:",
    step.nodeId,
    step.status
  );
}

console.log(
  "[OMEGA] Checkpoints:",
  result.checkpoints?.length ?? 0
);

console.log("[OMEGA] Evidence:", reportPath);

if (result.status !== "succeeded") {
  console.error("[OMEGA] Failure:", result.output);
  process.exitCode = 1;
}
