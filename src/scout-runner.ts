import { runScout } from "./agents/scout.js";
import { mkdir, writeFile } from "node:fs/promises";

async function main() {
  const report = await runScout();

  await mkdir("reports", { recursive: true });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const file = `reports/scout-${timestamp}.json`;

  await writeFile(file, JSON.stringify(report, null, 2));

  console.log("[SCOUT] Report saved:", file);
}

main().catch((error) => {
  console.error("[SCOUT] Failed:", error.message);
  process.exitCode = 1;
});
