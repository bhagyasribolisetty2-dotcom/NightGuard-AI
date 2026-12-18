import {
  tool,
  jsonObjectSchema,
  type JsonObject
} from "@future-agi/omega-core";

import { runScout } from "./agents/scout.js";
import { runSurgeon } from "./agents/surgeon.js";
import { runGuardian } from "./agents/guardian.js";
import { runReporter } from "./agents/reporter.js";

type ScoutReport = Awaited<ReturnType<typeof runScout>>;
type SurgeonReport = Awaited<ReturnType<typeof runSurgeon>>;
type GuardianReport = Awaited<ReturnType<typeof runGuardian>>;

function toJson(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}

const inputSchema = jsonObjectSchema({}, {
  additionalProperties: true
});

export function createNightGuardTools(workspace: string) {
  return [
    tool({
      name: "nightguard_surgeon",
      description: "Repair one supported SonarQube issue using Tirion.",
      inputSchema,
      mutating: true,

      annotations: {
        title: "Surgeon",
        readOnly: false,
        destructive: false,
        idempotent: false,
        risk: "medium",
        approval: {
          mode: "never",
          reason: "Restricted repair in a dedicated worktree."
        }
      },

      async execute(input) {
        console.log("[SUPERVISOR] Activating Surgeon");

        const scout = input as unknown as ScoutReport;

        if (!scout || !Array.isArray(scout.repairTasks)) {
          throw new Error("Missing Scout evidence");
        }

        const task = scout.repairTasks.find(
          item =>
            item.category === "code" &&
            item.rule === "typescript:S7737" &&
            item.file &&
            Number.isInteger(item.line)
        );

        if (!task || !task.file || !task.rule || !task.line) {
          throw new Error("No supported repair task found");
        }

        const repair = await runSurgeon(workspace, {
          id: task.id,
          category: task.category,
          file: task.file,
          rule: task.rule,
          line: task.line
        });

        return toJson({ scout, repair });
      }
    }),

    tool({
      name: "nightguard_guardian",
      description: "Verify repair integrity, types and tests.",
      inputSchema,
      mutating: true,

      annotations: {
        title: "Guardian",
        readOnly: false,
        destructive: false,
        idempotent: false,
        risk: "medium",
        approval: {
          mode: "never",
          reason: "Verification of the trusted project worktree."
        }
      },

      async execute(input) {
        console.log("[SUPERVISOR] Activating Guardian");

        const scout = input.scout as unknown as ScoutReport;
        const repair = input.repair as unknown as SurgeonReport;

        if (!scout || !repair || repair.workspace !== workspace) {
          throw new Error("Invalid repair evidence");
        }

        const verification = await runGuardian(repair);

        return toJson({
          scout,
          repair,
          verification
        });
      }
    }),

    tool({
      name: "nightguard_reporter",
      description: "Generate a morning report from verified evidence.",
      inputSchema,

      annotations: {
        title: "Reporter",
        readOnly: true,
        destructive: false,
        idempotent: true,
        risk: "low",
        approval: {
          mode: "never",
          reason: "Read-only evidence processing."
        }
      },

      async execute(input) {
        console.log("[SUPERVISOR] Activating Reporter");

        const scout = input.scout as unknown as ScoutReport;
        const repair = input.repair as unknown as SurgeonReport;
        const verification =
          input.verification as unknown as GuardianReport;

        if (!scout || !repair || !verification) {
          throw new Error("Incomplete workflow evidence");
        }

        const report = runReporter(
          scout,
          repair,
          verification
        );

        return toJson(report);
      }
    })
  ];
}
