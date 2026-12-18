import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

export interface TirionResult {
  schema_version: number;
  session_id: string;
  outcome: {
    status: string;
  };
  exit_code: number;
  exit_classification: string;
  final_text: string;
  tools: {
    calls: number;
    successes: number;
    errors: number;
    denials: number;
  };
  permissions: {
    mode: string;
    auto_approved: number;
    denied: number;
  };
  usage?: {
    turn?: {
      input_tokens?: number;
      output_tokens?: number;
      estimated_usd_micros?: number;
    };
  };
  effective_model?: string;
  model_steps?: number;
  sandbox_degraded: boolean;
  approval_bypass: boolean;
}

export function parseTirionResult(
  stdout: string,
  mode: "ask" | "build" = "ask"
): TirionResult {
  const result = JSON.parse(stdout) as TirionResult;

  if (
    result.schema_version !== 1 ||
    typeof result.session_id !== "string" ||
    typeof result.final_text !== "string"
  ) {
    throw new Error("Invalid Tirion response");
  }

  if (
    result.exit_code !== 0 ||
    result.outcome?.status !== "completed" ||
    result.exit_classification !== "success"
  ) {
    throw new Error("Tirion execution failed");
  }

  const violations: string[] = [];

  if (result.sandbox_degraded !== false) {
    violations.push("Sandbox degradation or missing status");
  }

  if (result.approval_bypass !== false) {
    violations.push("Approval bypass or missing status");
  }

  if (result.permissions?.mode !== "fail-on-ask") {
    violations.push("Unexpected permission mode");
  }

  if (result.permissions?.auto_approved !== 0) {
    violations.push("Automatic approvals detected or missing count");
  }

  if (result.permissions?.denied !== 0) {
    violations.push("Permission denials detected or missing count");
  }

  if (result.tools?.denials !== 0) {
    violations.push("Tool denials detected or missing count");
  }

  if (mode === "ask" && result.tools?.calls !== 0) {
    violations.push("Unexpected tool calls in ask mode");
  }

  if (violations.length > 0) {
    console.error("[TIRION] Safety diagnostics:", {
      sessionId: result.session_id,
      mode,
      sandboxDegraded: result.sandbox_degraded,
      approvalBypass: result.approval_bypass,
      permissions: result.permissions,
      tools: result.tools,
      violations
    });

    throw new Error(
      "Tirion safety verification failed: " +
      violations.join("; ")
    );
  }

  return result;
}

export class TirionClient {
  async ask(
    workspace: string,
    prompt: string
  ): Promise<TirionResult> {
    return this.run(workspace, prompt, "ask");
  }

  async repair(
    workspace: string,
    prompt: string
  ): Promise<TirionResult> {
    return this.run(workspace, prompt, "build");
  }

  private async run(
    workspace: string,
    prompt: string,
    mode: "ask" | "build"
  ): Promise<TirionResult> {
    // Pass only essential environment variables.
    // Provider authentication uses saved Tirion settings.
    const env: NodeJS.ProcessEnv = {};

    for (const key of [
      "PATH", "HOME", "USER", "LANG",
      "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME",
      "XDG_DATA_HOME", "XDG_CACHE_HOME",
      "XDG_RUNTIME_DIR"
    ]) {
      if (process.env[key] !== undefined) {
        env[key] = process.env[key];
      }
    }

    const args = [
      "--cd", workspace,
      "--mode", mode,
      "--access", mode === "ask" ? "manual" : "workspace",
      "--shell-sandbox", "required",
      "--prompt-permission-mode", "fail-on-ask",
      ...(mode === "ask"
        ? ["--deny-tool", "*"]
        : [
            "--allow-tool", "read_slice",
            "--allow-tool", "list_dir",
            "--allow-tool", "apply_patch",
            "--allow-tool", "write_file"
          ]),
      "--no-subagents",
      "--no-memory-auto-save",
      "--max-model-requests", mode === "ask" ? "3" : "8",
      "--max-output-tokens", "4096",
      "--timeout", mode === "ask" ? "120" : "180",
      "--format", "result-json",
      "--prompt", prompt
    ];

    const { stdout } = await execute(
      "tirion",
      args,
      {
        cwd: workspace,
        env,
        timeout: mode === "ask" ? 135000 : 195000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8"
      }
    );

    return parseTirionResult(stdout, mode);
  }
}
