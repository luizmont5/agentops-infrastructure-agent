import type { AIProvider, GenerateParams, GenerateResult } from "@agentops/ai-provider";
import { createDefaultOrchestrator, toToolEvidence } from "@agentops/agent-core";
import { describe, expect, it } from "vitest";

import { McpToolExecutor } from "./mcp/mcp-tool-executor.js";
import { resolveMcpLaunch, StdioMcpClient } from "./mcp/stdio-mcp-client.js";

describe("investigação com MCP", () => {
  it("grava evidência dos dois agentes e o diagnóstico só repete o que foi coletado", async () => {
    const client = new StdioMcpClient({ ...resolveMcpLaunch(), timeoutMs: 15_000, env: { INFRA_SOURCE: "mock" } });
    await client.connect();
    try {
      const result = await createDefaultOrchestrator(scriptedProvider(), undefined, new McpToolExecutor(client)).run(
        "A rede e o access point ap-02 falham juntos.",
      );

      expect(result.executedAgents).toEqual(["network-agent", "infrastructure-agent", "diagnostic-agent"]);
      expect(result.status).toBe("completed");
      expect(result.report.evidence.map((item) => item.description).join(" ")).toContain("ping_host");
      expect(result.report.evidence.map((item) => item.description).join(" ")).toContain("get_active_alerts");
      expect(result.report.evidence).toHaveLength(2);
      expect(result.report.evidence.map((item) => item.sourceAgentId).sort()).toEqual([
        "infrastructure-agent",
        "network-agent",
      ]);
      expect(result.report.evidence.every((item) => item.description.includes("CPU 99%"))).toBe(false);

      const ping = await client.callTool("ping_host", { device_id: "router-01" });
      const verified = toToolEvidence(
        "network-agent",
        "ping_host",
        { device_id: "router-01" },
        { status: ping.isError ? "error" : "ok", result: ping.result },
      );
      expect(verified).toMatchObject({
        kind: "tool",
        toolName: "ping_host",
        sourceAgentId: "network-agent",
        status: "ok",
        arguments: { device_id: "router-01" },
        result: { device_id: "router-01", reachable: true, rtt_ms: 8 },
      });
      expect(verified.executedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const missing = await client.callTool("get_device_status", { device_id: "missing" });
      const failed = toToolEvidence(
        "infrastructure-agent",
        "get_device_status",
        { device_id: "missing" },
        { status: "error", result: missing.result, errorMessage: "ausente" },
      );
      expect(failed.status).toBe("error");
      expect(failed.result).toMatchObject({ code: "device_not_found", device_id: "missing" });
      expect(failed.toolName).toBe("get_device_status");
    } finally {
      await client.close();
    }
  });
});

function scriptedProvider(): AIProvider {
  let plannerCalls = 0;
  return {
    id: "fake",
    model: "fake-model",
    async generate(params: GenerateParams): Promise<GenerateResult> {
      const instruction = params.systemInstruction ?? "";
      if (instruction.includes("Investigation planner")) {
        plannerCalls += 1;
        if (plannerCalls === 1) {
          return json({ action: "execute", agentId: "network-agent", reason: "Começar pela rede." });
        }
        if (plannerCalls === 2) {
          return json({ action: "execute", agentId: "infrastructure-agent", reason: "Ver alertas do dispositivo." });
        }
        return json({ action: "finish", reason: "Os dois domínios foram consultados." });
      }
      if (instruction.includes("Network Agent")) {
        return agentTurn(params, "ping_host", { device_id: "router-01" }, "Rede consultada.");
      }
      if (instruction.includes("Infrastructure Agent")) {
        return agentTurn(params, "get_active_alerts", {}, "Alertas consultados.");
      }
      const evidence = readToolEvidence(params.prompt);
      return json({
        diagnosis: "Evidência coletada pelas ferramentas.",
        evidence,
        hypotheses: [],
        limitations: [],
        recommendations: [],
        contradictions: [],
      });
    },
  };
}

function agentTurn(
  params: GenerateParams,
  toolName: string,
  args: Record<string, unknown>,
  summary: string,
): GenerateResult {
  if (params.tools !== undefined && !params.messages?.some((message) => message.role === "tool")) {
    return {
      text: "",
      provider: "fake",
      model: "fake-model",
      toolCalls: [{ name: toolName, arguments: args }],
    };
  }
  if (params.tools !== undefined) {
    return { text: "sem novas ferramentas", provider: "fake", model: "fake-model" };
  }
  return json({
    status: "success",
    summary,
    findings: [{ description: summary, confidence: 0.8 }],
    evidence: [{ description: "CPU 99%" }],
    uncertainties: [],
    suggestedNextAgents: [],
  });
}

function readToolEvidence(prompt: string): Array<{ description: string; sourceAgentId: string }> {
  const start = prompt.indexOf("{");
  if (start < 0) {
    return [];
  }
  const parsed: unknown = JSON.parse(prompt.slice(start));
  if (typeof parsed !== "object" || parsed === null || !("evidence" in parsed) || !Array.isArray(parsed.evidence)) {
    return [];
  }
  return parsed.evidence.flatMap((item) => {
    if (typeof item !== "object" || item === null || !("description" in item) || !("sourceAgentId" in item)) {
      return [];
    }
    const description = item.description;
    const sourceAgentId = item.sourceAgentId;
    if (typeof description !== "string" || typeof sourceAgentId !== "string") {
      return [];
    }
    return [{ description, sourceAgentId }];
  });
}

function json(value: unknown): GenerateResult {
  return { text: JSON.stringify(value), provider: "fake", model: "fake-model" };
}
