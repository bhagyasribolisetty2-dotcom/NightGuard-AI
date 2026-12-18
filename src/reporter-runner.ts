import {
  readdir,
  readFile,
  writeFile
} from "node:fs/promises";

import { runReporter } from "./agents/reporter.js";

async function readLatest(prefix: string) {
  const files = (await readdir("reports"))
    .filter(name =>
      name.startsWith(prefix + "-") &&
      name.endsWith(".json")
    )
    .sort((a, b) => a.localeCompare(b, "en"));

  const latest = files.at(-1);

  if (!latest) {
    throw new Error(`No ${prefix} report found`);
  }

  console.log("[REPORTER] Reading:", latest);

  return JSON.parse(
    await readFile(`reports/${latest}`, "utf8")
  );
}

async function main() {
  console.log("[REPORTER] Generating morning report");

  const scout = await readLatest("scout");
  const surgeon = await readLatest("surgeon");
  const guardian = await readLatest("guardian");

  if (!scout.repairTasks.some(
    (task: { id: string }) => task.id === surgeon.taskId
  )) {
    throw new Error("Repair task not found in Scout report");
  }

  const report = runReporter(
    scout,
    surgeon,
    guardian
  );

  const filename =
    `reports/morning-${
      new Date().toISOString().replace(/[:.]/g, "-")
    }.json`;

  await writeFile(
    filename,
    JSON.stringify(report, null, 2),
    { mode: 0o600 }
  );

  console.log("\n=== NIGHTGUARD MORNING REPORT ===");
  console.log("Detected issues:", report.overview.detectedIssues);
  console.log("Planned tasks:", report.overview.plannedTasks);
  console.log("Repairs generated:", report.overview.repairsGenerated);
  console.log("Locally verified:", report.overview.locallyVerified);
  console.log("Repaired file:", report.repair.file);
  console.log("Repair duration:", report.repair.durationSeconds, "seconds");
  console.log("Estimated Tirion cost:", report.cost.estimatedTirionUsd, "USD");
  console.log("Denied tool calls:", report.safety.deniedToolCalls);
  console.log("Sonar status:", report.verification.sonarStatus);
  console.log("Merge allowed:", report.safety.mergeAllowed);
  console.log("Next action:", report.nextAction);
  console.log("\n[REPORTER] Saved:", filename);
}

main().catch(error => {
  console.error("[REPORTER] Failed:", error.message);
  process.exitCode = 1;
});
