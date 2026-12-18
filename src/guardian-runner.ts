import {
  readdir,
  readFile,
  writeFile
} from "node:fs/promises";

import { runGuardian } from "./agents/guardian.js";

async function main() {
  const files = (await readdir("reports"))
    .filter(name =>
      name.startsWith("surgeon-") &&
      name.endsWith(".json")
    )
    .sort((a, b) => a.localeCompare(b, "en"));

  const latest = files.at(-1);

  if (!latest) {
    throw new Error("No Surgeon report found");
  }

  console.log("[GUARDIAN] Reading:", latest);

  const repair = JSON.parse(
    await readFile(`reports/${latest}`, "utf8")
  );

  const report = await runGuardian(repair);

  const filename =
    `reports/guardian-${
      new Date().toISOString().replace(/[:.]/g, "-")
    }.json`;

  await writeFile(
    filename,
    JSON.stringify(report, null, 2),
    { mode: 0o600 }
  );

  console.log("[GUARDIAN] Status:", report.status);
  console.log("[GUARDIAN] Sonar:", report.sonarVerification);
  console.log("[GUARDIAN] Merge allowed:", report.mergeAllowed);
  console.log("[GUARDIAN] Report saved:", filename);

  if (report.status === "verification_failed") {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("[GUARDIAN] Failed:", error.message);
  process.exitCode = 1;
});
