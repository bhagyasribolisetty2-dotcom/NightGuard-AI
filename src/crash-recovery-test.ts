import {
  createOmega,
  createWorkflowCheckpointer,
  FileWorkflowRunStore,
  FileOmegaDurableTaskJournalStore,
  ToolRegistry,
  jsonObjectSchema,
  tool
} from "@future-agi/omega-core";

import {
  mkdir,
  appendFile,
  readFile
} from "node:fs/promises";

import { setTimeout as delay } from "node:timers/promises";

const runId = process.env.NIGHTGUARD_CRASH_ID;

if (!runId || !/^crash-[a-zA-Z0-9-]+$/.test(runId)) {
  throw new Error("Missing or invalid crash test ID");
}

const directory = `.omega/crash-tests/${runId}`;

await mkdir(directory, {
  recursive: true,
  mode: 0o700
});

const auditPath = `${directory}/audit.log`;

async function audit(message: string) {
  const line = `${new Date().toISOString()} ${message}`;

  console.log(line);

  await appendFile(auditPath, line + "\n", {
    mode: 0o600
  });
}

const tools = new ToolRegistry();

const inputSchema = jsonObjectSchema({}, {
  additionalProperties: true
});

tools.register(
  tool({
    name: "test_scout",
    description: "Simulate a completed investigation.",
    inputSchema,

    annotations: {
      readOnly: true,
      idempotent: true,
      risk: "low"
    },

    async execute() {
      await audit("SCOUT_EXECUTED");

      return {
        detectedIssues: 5,
        status: "completed"
      };
    }
  })
);

tools.register(
  tool({
    name: "test_reporter",
    description: "Simulate the next workflow stage.",
    inputSchema,

    annotations: {
      readOnly: true,
      idempotent: true,
      risk: "low"
    },

    async execute(input) {
      await audit("REPORTER_STARTED");

      if (process.env.NIGHTGUARD_SIMULATE_CRASH === "1") {
        console.log("[CRASH TEST] Waiting for termination");

        await delay(60000);
      }

      await audit("REPORTER_COMPLETED");

      return {
        status: "completed",
        scoutEvidence: input
      };
    }
  })
);

const journal = {
  store: new FileOmegaDurableTaskJournalStore(
    `${directory}/journal.json`
  ),
  runId,
  epochId: "crash-test"
};

const app = createOmega({
  tools,
  journal
});

const checkpointer = createWorkflowCheckpointer({
  store: new FileWorkflowRunStore(
    `${directory}/checkpoints.json`
  ),
  durability: "sync",
  maxCheckpoints: 30
});

const workflow = {
  id: "nightguard-crash-test",
  name: "NightGuard Crash Recovery Test",
  entryNodeIds: ["input"],
  outputNodeId: "final",

  nodes: [
    {
      id: "input",
      kind: "input"
    },
    {
      id: "scout",
      kind: "tool",
      config: {
        tool: "test_scout",
        arguments: {}
      }
    },
    {
      id: "reporter",
      kind: "tool",
      config: {
        tool: "test_reporter",
        inputFrom: "nodes.scout.content"
      }
    },
    {
      id: "final",
      kind: "output",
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
      id: "scout-reporter",
      source: "scout",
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

const previousState = await app.getWorkflowState(
  runId,
  { checkpointer }
);

console.log("[OMEGA] Thread:", runId);
console.log(
  "[OMEGA] Previous status:",
  previousState?.status ?? "new"
);

console.log(
  "[OMEGA] Pending nodes:",
  previousState?.nextNodeIds ?? []
);

if (previousState?.status === "succeeded") {
  throw new Error("This test thread has already completed");
}

const result = await app.runWorkflow(
  workflow as Parameters<typeof app.runWorkflow>[0],
  "NightGuard controlled crash recovery",
  {
    threadId: runId,
    checkpointer
  }
);

console.log("[OMEGA] Final status:", result.status);

for (const step of result.steps) {
  console.log("[OMEGA]", step.nodeId, step.status);
}

const log = await readFile(auditPath, "utf8");

const scoutCount =
  log.match(/SCOUT_EXECUTED/g)?.length ?? 0;

const reporterCompleted =
  log.match(/REPORTER_COMPLETED/g)?.length ?? 0;

console.log("[VERIFY] Scout executions:", scoutCount);

console.log(
  "[VERIFY] Reporter completions:",
  reporterCompleted
);

if (
  result.status === "succeeded" &&
  scoutCount === 1 &&
  reporterCompleted === 1
) {
  console.log("[VERIFY] CRASH RECOVERY PASSED");
} else {
  console.error("[VERIFY] CRASH RECOVERY NOT VERIFIED");
  process.exitCode = 1;
}
