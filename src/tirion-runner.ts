import { TirionClient } from "./integrations/tirion.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";

async function main() {
  const workspace = join(homedir(), "tirion-test");

  await mkdir(workspace, { recursive: true });

  const tirion = new TirionClient();

  console.log("[TIRION] Starting connection test...");

  const result = await tirion.ask(
    workspace,
    "Reply only with NIGHTGUARD_BACKEND_CONNECTED."
  );

  if (
    result.final_text.trim() !==
    "NIGHTGUARD_BACKEND_CONNECTED"
  ) {
    throw new Error("Unexpected test response");
  }

  console.log("[TIRION] Response:", result.final_text);
  console.log("[TIRION] Session:", result.session_id);
  console.log("[TIRION] Model:", result.effective_model);
  console.log("[TIRION] Status:", result.outcome.status);
  console.log("[TIRION] Tool calls:", result.tools.calls);
  console.log(
    "[TIRION] Sandbox degraded:",
    result.sandbox_degraded
  );

  const micros = result.usage?.turn?.estimated_usd_micros;

  console.log(
    "[TIRION] Estimated cost:",
    typeof micros === "number"
      ? "$" + (micros / 1000000).toFixed(6)
      : "Unavailable"
  );

  console.log("[TIRION] Backend connection verified");
}

main().catch(() => {
  console.error("[TIRION] Connection or validation failed");
  process.exitCode = 1;
});
