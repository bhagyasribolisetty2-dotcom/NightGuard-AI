import { createVerifiedCommit } from "./agents/commit-repair.js";
import { publishVerifiedRepair } from "./agents/remote-publisher.js";
import { runRemoteGuardian } from "./agents/remote-guardian.js";
import { assertPublishable, type PublishEvidence } from "./agents/publish-policy.js";

import { execFileSync } from "node:child_process";
import {
  tool,
  jsonObjectSchema,
  type JsonObject
} from "@future-agi/omega-core";

import { runScout } from "./agents/scout.js";
import { runSurgeon } from "./agents/surgeon.js";
import { runGuardian } from "./agents/guardian.js";
import { runReporter } from "./agents/reporter.js";
import { decideNextAction } from "./agents/decision.js";

type ScoutReport = Awaited<ReturnType<typeof runScout>> & {
  revisionSafety?: {
    verified: boolean;
    reason: string;
    analysisId?: string;
    revision?: string;
  };
};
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

        if (process.env.NIGHTGUARD_REPAIR_ENABLED !== "true") {
  const decision = {
    action: "skip" as const,
    status: "repair_disabled",
    reason: "Repairs are disabled in the website configuration. No repository files were modified."
  };

  console.log("[SURGEON] Skipped: repairs disabled by website configuration.");

  return toJson({ scout, decision });
}

const decision = decideNextAction(scout);

        if (decision.action === "skip") {
          console.log("[SURGEON] Skipped:", decision.reason);

          return toJson({ scout, decision });
        }

        const task = decision.task;

        if (!task.file || !task.rule || !task.line) {
          throw new Error("Invalid supported repair task");
        }

        const safety = scout.revisionSafety;

        if (!safety?.verified || !safety.revision) {
          throw new Error("Repair blocked: missing verified revision");
        }

        const currentRevision = execFileSync(
          "/usr/bin/git",
          ["rev-parse", "HEAD"],
          {
            cwd: workspace,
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
          }
        ).trim();

        if (currentRevision !== safety.revision) {
          throw new Error("Repair blocked: workspace revision changed");
        }

        console.log("[SAFETY] Pre-repair revision verified");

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

        const decision = input.decision as
  | {
      action?: string;
      status?: string;
      reason?: string;
    }
  | undefined;

if (
  !repair &&
  scout &&
  Array.isArray(scout.repairTasks) &&
  decision?.action === "skip"
) {
  console.log("[GUARDIAN] Skipped:", decision.reason);

  return toJson({ scout, decision });
}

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
      name: "nightguard_publisher",
      description: "Publish a verified repair as a draft PR.",
      inputSchema,
      mutating: true,
      annotations: {
        title: "Publisher",
        readOnly: false,
        destructive: false,
        idempotent: false,
        risk: "medium",
        approval: {
          mode: "never",
          reason: "Explicitly enabled restricted draft publishing."
        }
      },

      async execute(input) {
        if (!input.repair || !input.verification) {
          return toJson({
            ...input,
            publication: { status: "skipped", mergeAllowed: false }
          });
        }

        if (process.env.NIGHTGUARD_ENABLE_PUBLISH !== "1") {
          return toJson({
            ...input,
            publication: { status: "disabled", mergeAllowed: false }
          });
        }

        const scout = input.scout as unknown as ScoutReport;
        const repair = input.repair as unknown as SurgeonReport;
        const verification =
          input.verification as unknown as GuardianReport;

        if (verification.status !== "local_verification_passed") {
          return toJson({
            ...input,
            publication: {
              status: "verification_failed",
              mergeAllowed: false
            }
          });
        }

        if (!scout.revisionSafety || repair.workspace !== workspace) {
          throw new Error("Invalid publishing evidence");
        }

        const repository = process.env.NIGHTGUARD_GITHUB_REPO;

        if (!repository) {
          throw new Error("Missing authorized repository");
        }

        const evidence: PublishEvidence = {
          revisionSafety: scout.revisionSafety,
          repair,
          verification
        };

        assertPublishable(evidence);

        console.log("[SUPERVISOR] Activating Publisher");

        const committed = await createVerifiedCommit(
          evidence,
          repository
        );

        const publication = await publishVerifiedRepair(
          evidence,
          repository,
          committed.commit
        );

        return toJson({ ...input, publication });
      }
    }),

    tool({
      name: "nightguard_remote_guardian",
      description: "Inspect trusted remote repair verification.",
      inputSchema,
      annotations: {
        title: "Remote Guardian",
        readOnly: true,
        destructive: false,
        idempotent: true,
        risk: "low",
        approval: {
          mode: "never",
          reason: "Read-only remote verification."
        }
      },

      async execute(input) {
        const publication = input.publication as unknown as
          Awaited<ReturnType<typeof publishVerifiedRepair>>;

        if (publication?.status !== "draft_pr_created") {
          return toJson({
            ...input,
            remoteVerification: {
              status: "not_run",
              mergeAllowed: false
            }
          });
        }

        const remoteVerification = await runRemoteGuardian(
          publication,
          workspace
        );

        return toJson({ ...input, remoteVerification });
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

        if (
  scout &&
  !repair &&
  !verification &&
  Array.isArray(scout.repairTasks)
) {
  const existingDecision = input.decision as
    | {
        action?: string;
        status?: string;
        reason?: string;
      }
    | undefined;

  const decision =
    existingDecision?.action === "skip"
      ? existingDecision
      : decideNextAction(scout);

  if (decision.action === "skip") {
            return toJson({
              agent: "Reporter",
              version: "1.1",
              generatedAt: new Date().toISOString(),
              status: decision.status,
              target: scout.target,
              revisionSafety: scout.revisionSafety ?? null,
              overview: {
                detectedIssues: scout.totalIssues,
                plannedTasks: scout.repairTasks.length,
                repairsGenerated: 0,
                locallyVerified: 0,
                mergedRepairs: 0
              },
              scout: {
                originalQualityGate: scout.qualityGate,
                analysisAvailable: scout.analysisAvailable,
                failedConditions: scout.failedConditions,
                repairTasks: scout.repairTasks
              },
              repair: null,
              verification: {
                localStatus: "not_run",
                checks: [],
                sonarStatus: scout.qualityGate
              },
              safety: {
                deniedToolCalls: 0,
                toolCalls: 0,
                humanApproval: "not_requested",
                mergeAllowed: false
              },
              cost: {
                estimatedTirionUsd: 0
              },
              nextAction: decision.reason
            });
          }
        }

        if (!scout || !repair || !verification) {
          throw new Error("Incomplete workflow evidence");
        }

        const report = runReporter(
          scout,
          repair,
          verification
        );

        return toJson({
          ...report,
          publication: input.publication ?? null,
          remoteVerification: input.remoteVerification ?? null,
          target: scout.target,
          revisionSafety: scout.revisionSafety ?? null
        });
      }
    })
  ];
}
