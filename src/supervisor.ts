import {
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync
} from "node:fs";

import { execFileSync } from "node:child_process";

import {
  approvalStep,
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
import { SonarQubeClient } from "./integrations/sonarqube.js";
import { verifyRevision } from "./agents/revision.js";
import { decideNextAction } from "./agents/decision.js";

import type { AnalysisTarget } from "./types/issue.js";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
type NightGuardWorkflowNode =
  import("@future-agi/omega-core").OmegaWorkflowStepLike extends infer T
    ? T extends { node: infer N }
      ? N
      : T
    : never;

function getAnalysisTarget(): AnalysisTarget {
  const pr = process.env.NIGHTGUARD_TARGET_PR;
  const branch = process.env.NIGHTGUARD_TARGET_BRANCH;

  if (pr !== undefined && branch !== undefined) {
    throw new Error("Choose either a pull request or a branch");
  }

  if (pr !== undefined) {
    if (!/^[1-9][0-9]*$/.test(pr)) {
      throw new Error("Invalid pull request number");
    }

    return { kind: "pullRequest", id: pr };
  }

  if (branch !== undefined) {
    if (!branch.trim()) {
      throw new Error("Invalid target branch");
    }

    return { kind: "branch", name: branch };
  }

  return { kind: "default" };
}

const analysisTarget = getAnalysisTarget();

console.log(
  "[OMEGA] Analysis target:",
  JSON.stringify(analysisTarget)
);

const resumeId = process.env.NIGHTGUARD_RESUME_ID;

const runId = resumeId ?? `nightguard-${randomUUID()}`;

if (!/^nightguard-[a-f0-9-]{36}$/.test(runId)) {
  throw new Error("Invalid NightGuard run ID");
}

console.log(
  "[OMEGA] Execution mode:",
  resumeId ? "RECOVERY" : "NEW RUN"
);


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





      const sonar = new SonarQubeClient();

      const before = await sonar.getLatestAnalysis(
        analysisTarget
      ).catch(() => null);

      const report = await runScout(analysisTarget);

      const after = await sonar.getLatestAnalysis(
        analysisTarget
      ).catch(() => null);

      const revisionSafety = verifyRevision(
        before,
        after,
        gitWorkspace("rev-parse", "HEAD")
      );

      console.log(
        "[SAFETY] Revision:",
        revisionSafety.reason
      );

      const decision = decideNextAction(report);

      if (
        decision.action === "repair" &&
        !revisionSafety.verified
      ) {
        throw new Error(
          "Repair blocked: " + revisionSafety.reason
        );
      }


      console.log(
        "[SUPERVISOR] Detected issues:",
        report.totalIssues
      );

      return JSON.parse(
        JSON.stringify({ ...report, revisionSafety })
      ) as JsonObject;
    }
  })
);

const workspace = process.env.NIGHTGUARD_REPAIR_WORKSPACE;

if (!workspace) {
  throw new Error("Missing NIGHTGUARD_REPAIR_WORKSPACE");
}


const workspaceRoot = realpathSync(workspace);

function gitWorkspace(...args: string[]) {
  return execFileSync("/usr/bin/git", args, {
    cwd: workspaceRoot,
    encoding: "utf8",
    timeout: 15000,
    env: {
      PATH: "/usr/bin:/bin",
      LANG: "C",
      LC_ALL: "C",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TERMINAL_PROMPT: "0"
    }
  }).trim();
}

const identity = {
  runId,
  workflowVersion:
    process.env.NIGHTGUARD_EXTENDED_WORKFLOW === "1"
      ? "v3"
      : "v2",
  publishingEnabled:
    process.env.NIGHTGUARD_ENABLE_PUBLISH === "1",
  githubRepository:
    process.env.NIGHTGUARD_GITHUB_REPO ?? "",
  workspace: workspaceRoot,
  branch: gitWorkspace("branch", "--show-current"),
  baseCommit: gitWorkspace("rev-parse", "HEAD"),
  analysisTarget: JSON.stringify(analysisTarget),
  sonarProject: process.env.SONAR_PROJECT_KEY ?? "",
  sonarOrganization: process.env.SONAR_ORGANIZATION ?? ""
};

if (!identity.branch.startsWith("repair/")) {
  throw new Error("A dedicated repair branch is required");
}

const manifestPath =
  `.omega/nightguard/${runId}-manifest.json`;

if (resumeId) {
  if (!existsSync(manifestPath)) {
    throw new Error("Recovery manifest not found");
  }

  const saved = JSON.parse(
    readFileSync(manifestPath, "utf8")
  );

  for (const key of Object.keys(identity) as
    (keyof typeof identity)[]) {
    if (saved[key] !== identity[key]) {
      throw new Error(
        `Recovery identity mismatch: ${key}`
      );
    }
  }

  console.log("[RECOVERY] Workspace identity verified");

} else {
  if (gitWorkspace("status", "--porcelain")) {
    throw new Error("Repair workspace must be clean");
  }

  writeFileSync(
    manifestPath,
    JSON.stringify(identity, null, 2),
    { mode: 0o600, flag: "wx" }
  );
}

for (const agentTool of createNightGuardTools(workspaceRoot)) {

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

const workflow: {
  id: string;
  name: string;
  entryNodeIds: string[];
  outputNodeId: string;
  nodes: NightGuardWorkflowNode[];
  edges: {
  id: string;
  source: string;
  target: string;
  kind: "next" | "branch" | "fallback" | "error";
  condition?: {
    path?: string;
    equals?: string;
  };
}[];
} = {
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

if (process.env.NIGHTGUARD_EXTENDED_WORKFLOW === "1") {
  workflow.id = "nightguard-pipeline-v3";

  const reporter = workflow.nodes.find(
    node => node.id === "reporter"
  );

  if (!reporter?.config) {
    throw new Error("Missing Reporter node");
  }

  reporter.config.inputFrom =
  "nodes.guardian.content";

  workflow.nodes.push(
  approvalStep("publisher-approval", {
    approvalId: "nightguard-publisher-approval",
    label: "Human Publishing Approval",
    reason:
      "Review the verified repair before allowing the Publisher agent to proceed.",
    required: true,
    allowedDecisions: ["approve", "reject"]
  }).node,
  {
    id: "publisher",
    kind: "tool",
    label: "Publisher",
    config: {
      tool: "nightguard_publisher",
      inputFrom: "nodes.guardian.content"
    }
  },
  {
    id: "remote_guardian",
    kind: "tool",
    label: "Remote Guardian",
    config: {
      tool: "nightguard_remote_guardian",
      inputFrom: "nodes.publisher.content"
    }
  }
);

 workflow.edges = workflow.edges.filter(
  edge =>
    edge.id !== "guardian-reporter" &&
    edge.id !== "guardian-publisher"
);

workflow.edges.push(
  {
  id: "guardian-approval",
  source: "guardian",
  target: "publisher-approval",
  kind: "branch",
  condition: {
    path: "output.status",
    equals: "local_verification_passed"
  }
},
{
  id: "guardian-reporter",
  source: "guardian",
  target: "reporter",
  kind: "fallback"
},
  {
    id: "approval-publisher",
    source: "publisher-approval",
    target: "publisher",
    kind: "next"
  },
  {
    id: "publisher-remote-guardian",
    source: "publisher",
    target: "remote_guardian",
    kind: "next"
  },
  {
    id: "remote-guardian-reporter",
    source: "remote_guardian",
    target: "reporter",
    kind: "next"
  }
);
}

console.log("================================");
console.log("     NIGHTGUARD AI SUPERVISOR");
console.log("================================");
console.log("[OMEGA] Run ID:", runId);
console.log("[OMEGA] Started:", new Date().toISOString());


const previousState = await app.getWorkflowState(
  runId,
  { checkpointer }
);

if (resumeId) {
  if (!previousState) {
    throw new Error("No recovery checkpoint found");
  }

  console.log(
    "[RECOVERY] Previous status:",
    previousState.status
  );

  console.log(
    "[RECOVERY] Pending nodes:",
    previousState.nextNodeIds
  );

  if (previousState.status !== "running") {
    throw new Error(
      "Only interrupted running workflows can resume"
    );
  }

  const pending = previousState.nextNodeIds;

  if (
    pending.length !== 1 ||
    !["input", "scout"].includes(pending[0])
  ) {
    throw new Error(
      "Manual reconciliation required before recovery"
    );
  }

  if (gitWorkspace("status", "--porcelain")) {
    throw new Error(
      "Interrupted workspace contains changes"
    );
  }

  console.log("[RECOVERY] Safe checkpoint accepted");

} else if (previousState) {
  throw new Error("Unexpected existing workflow state");
}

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
