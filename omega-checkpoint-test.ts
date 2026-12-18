import {
  createOmega,
  createWorkflowCheckpointer,
  FileWorkflowRunStore,
  EchoModelProvider,
  ToolRegistry,
  SkillRegistry
} from "@future-agi/omega-core";

import { readFileSync } from "node:fs";

const workflow = JSON.parse(
  readFileSync("omega.workflow.json", "utf8")
);

import { scaffoldTools } from "./tools.js";
import { scaffoldSkills } from "./skills.js";

const store = new FileWorkflowRunStore(
  ".omega/nightguard/checkpoint-test.json"
);

const checkpointer = createWorkflowCheckpointer({
  store,
  durability: "sync",
  maxCheckpoints: 20
});

const tools = new ToolRegistry();

for (const tool of scaffoldTools) {
  tools.register(tool);
}

const skills = new SkillRegistry();

for (const skill of scaffoldSkills) {
  skills.register(skill);
}

const app = createOmega({
  providers: [new EchoModelProvider()],
  tools,
  skills
});

const threadId = "nightguard-test-" + Date.now();

console.log("[OMEGA] Starting checkpoint test");
console.log("[OMEGA] Thread:", threadId);

const result = await app.runWorkflow(
  workflow as Parameters<typeof app.runWorkflow>[0],
  "NightGuard checkpoint test",
  {
    threadId,
    checkpointer
  }
);

console.log("[OMEGA] Result:", result);

const state = await app.getWorkflowState(
  threadId,
  { checkpointer }
);

console.log("[OMEGA] Saved state:", state);

if (!state) {
  throw new Error("No checkpoint found");
}

if (result.status !== "succeeded") {
  throw new Error("Workflow execution failed");
}

console.log("[OMEGA] Checkpoint test PASSED");
