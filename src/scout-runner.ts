import { runScout } from "./agents/scout.js";
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { AnalysisTarget } from "./types/issue.js";

async function main() {
  const { values } = parseArgs({
    options: {
      pr: { type: "string" },
      branch: { type: "string" }
    },
    strict: true,
    allowPositionals: false
  });

  if (
    values.pr !== undefined &&
    values.branch !== undefined
  ) {
    throw new Error("Choose either --pr or --branch");
  }

  let target: AnalysisTarget = { kind: "default" };

  if (values.pr !== undefined) {
    if (!/^[1-9][0-9]*$/.test(values.pr)) {
      throw new Error("Invalid pull request number");
    }

    target = {
      kind: "pullRequest",
      id: values.pr
    };
  }

  if (values.branch !== undefined) {
    if (!values.branch.trim()) {
      throw new Error("Branch name cannot be empty");
    }

    target = {
      kind: "branch",
      name: values.branch
    };
  }

  const report = await runScout(target);

  await mkdir("reports", { recursive: true });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const file = `reports/scout-${timestamp}.json`;

  await writeFile(
    file,
    JSON.stringify(report, null, 2),
    { mode: 0o600 }
  );

  console.log("[SCOUT] Report saved:", file);
}

main().catch((error) => {
  console.error("[SCOUT] Failed:", error.message);
  process.exitCode = 1;
});
