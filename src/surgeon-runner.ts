import { runSurgeon } from "./agents/surgeon.js";
import {
  readFile,
  readdir,
  mkdir,
  writeFile
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

async function main() {
  const reports = await readdir("reports");

  const latest = reports
    .filter(
      name =>
        name.startsWith("scout-") &&
        name.endsWith(".json")
    )
    .sort((a, b) => a.localeCompare(b, "en"))
    .at(-1);

  if (!latest) {
    throw new Error("No Scout report found");
  }

  const report = JSON.parse(
    await readFile(join("reports", latest), "utf8")
  );

  const task = report.repairTasks.find(
    (item: { id: string }) =>
      item.id === "issue-AaKEt8whUksCjy7gEjro"
  );

  if (!task) {
    throw new Error("Expected repair task not found");
  }

  const workspace = join(
    homedir(),
    "NightGuard-Worktrees",
    "second-attempt"
  );

  const result = await runSurgeon(workspace, task);

  await mkdir("reports", { recursive: true });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const output = join(
    "reports",
    `surgeon-${timestamp}.json`
  );

  await writeFile(
    output,
    JSON.stringify(result, null, 2),
    { mode: 0o600 }
  );

  console.log(result.diff);
  console.log("[SURGEON] Report saved:", output);
}

main().catch(error => {
  console.error("[SURGEON] Failed:", error.message);
  console.error("[SURGEON] Inspect repair workspace before retrying");
  process.exitCode = 1;
});
