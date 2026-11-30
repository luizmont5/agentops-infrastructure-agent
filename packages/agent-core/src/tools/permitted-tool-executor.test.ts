import type { ToolDefinition } from "@agentops/ai-provider";
import { describe, expect, it } from "vitest";

import { parseAgentResult } from "../agents/base-agent.js";
import type { ToolExecutor } from "./tool-executor.js";
import { PermittedToolExecutor } from "./permitted-tool-executor.js";

const tools: ToolDefinition[] = [
  { name: "ping_host", description: "ping", inputSchema: { type: "object" } },
  { name: "get_device_logs", description: "logs", inputSchema: { type: "object" } },
];

describe("PermittedToolExecutor", () => {
  it("não chama o executor interno quando a ferramenta está fora da allowlist", async () => {
    let calls = 0;
    const inner: ToolExecutor = {
      async listTools() {
        return tools;
      },
      async execute() {
        calls += 1;
        return { status: "ok", result: { calls } };
      },
    };
    const permitted = new PermittedToolExecutor(inner, ["ping_host"], 4);
    const listed = await permitted.listTools();
    const denied = await permitted.execute("get_device_logs", { device_id: "router-01" });

    expect(listed.map((tool) => tool.name)).toEqual(["ping_host"]);
    expect(denied.status).toBe("error");
    expect(calls).toBe(0);
  });

  it("recusa a quinta chamada sem encaminhar ao executor interno", async () => {
    let calls = 0;
    const inner: ToolExecutor = {
      async listTools() {
        return tools;
      },
      async execute() {
        calls += 1;
        return { status: "ok", result: { calls } };
      },
    };
    const permitted = new PermittedToolExecutor(inner, ["ping_host"], 4);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const result = await permitted.execute("ping_host", { device_id: "router-01" });
      expect(result.status).toBe("ok");
    }
    const blocked = await permitted.execute("ping_host", { device_id: "router-01" });

    expect(blocked.status).toBe("error");
    expect(blocked.result).toMatchObject({ code: "tool_call_limit" });
    expect(calls).toBe(4);
  });
});

describe("parseAgentResult", () => {
  it("descarta evidência escrita pelo modelo", () => {
    const result = parseAgentResult(
      JSON.stringify({
        status: "success",
        summary: "CPU alta",
        findings: [{ description: "CPU alta", confidence: 0.4 }],
        evidence: [{ description: "CPU 99%" }],
        uncertainties: [],
        suggestedNextAgents: [],
      }),
      "infrastructure-agent",
    );

    expect(result.evidence).toEqual([]);
    expect(result.findings).toHaveLength(1);
  });
});
