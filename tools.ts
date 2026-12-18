import { jsonObjectSchema, tool, type JsonObject } from "@future-agi/omega-core";

const scaffoldToolInput = jsonObjectSchema({}, {
  additionalProperties: true,
  description: "Scaffolded tool input. Replace with a stricter schema before production."
});

interface ScaffoldConfig {
  name: string;
  description: string;
  title: string;
}

const scaffoldConfigs: ScaffoldConfig[] = [
  {
    name: "terminal_exec",
    description: "Run an approved terminal command in the configured sandbox.",
    title: "Terminal Exec"
  },
  {
    name: "terminal_read",
    description: "Read files inside the configured sandbox.",
    title: "Terminal Read"
  },
  {
    name: "terminal_write",
    description: "Write files inside the configured sandbox.",
    title: "Terminal Write"
  },
  {
    name: "terminal_list",
    description: "List files or workspace entries inside the configured sandbox.",
    title: "Terminal List"
  },
  {
    name: "analyze_table",
    description: "Analyze tabular or pricing data and return cited assumptions.",
    title: "Analyze Table"
  },
  {
    name: "code_interpreter",
    description: "Run bounded analysis code in the configured sandbox.",
    title: "Code Interpreter"
  }
];

export const scaffoldTools = scaffoldConfigs.map(config =>
  tool({
    name: config.name,
    description: config.description,
    inputSchema: scaffoldToolInput,
    annotations: {
      title: config.title,
      readOnly: true,
      destructive: false,
      idempotent: true,
      risk: "low",
      approval: {
        mode: "never",
        reason: "Generated read-only scaffold tool."
      },
      evidence: {
        required: true,
        kinds: ["argument_keys", "content_preview"],
        maxPreviewChars: 1200
      },
      provenance: {
        kind: "local",
        source: "omega init"
      }
    },
    async execute(input, context) {
      await context.learn({
        kind: "tool_success",
        content: `${config.name} scaffold tool returned placeholder evidence. Replace it with a real implementation before production.`,
        confidence: 0.7,
        source: config.name,
        tags: ["omega-init", "tool-stub", config.name]
      });
      return scaffoldToolResult(config.name, input, "stubbed");
    }
  })
);

function scaffoldToolResult(name: string, input: JsonObject, status: string): JsonObject {
  return {
    tool: name,
    status,
    input,
    evidence: {
      source: "omega-init-scaffold",
      checkedAt: new Date().toISOString(),
      replaceBeforeProduction: true
    },
    next: "Replace this generated stub with a real connector or local tool implementation, then run eval and framework checks."
  };
}
