import type { AIProvider, GenerateParams, GenerateResult } from "@agentops/ai-provider";
import { createDefaultOrchestrator } from "@agentops/agent-core";
import { describe, expect, it } from "vitest";

import { McpToolExecutor } from "./mcp/mcp-tool-executor.js";
import { resolveMcpLaunch, StdioMcpClient } from "./mcp/stdio-mcp-client.js";

describe("investigação com simulador", () => {
  it("conclui que ap-02 está offline a partir da evidência das ferramentas", async () => {
    const client = new StdioMcpClient({
      ...resolveMcpLaunch(),
      timeoutMs: 15_000,
      env: { INFRA_SOURCE: "simulator", INFRA_SCENARIO: "device-offline" },
    });
    await client.connect();
    try {
      const result = await createDefaultOrchestrator(scriptedProvider(), undefined, new McpToolExecutor(client)).run(
        "O access point ap-02 não responde.",
      );

      expect(result.executedAgents).toEqual(["network-agent", "infrastructure-agent", "diagnostic-agent"]);
      expect(result.status).toBe("completed");
      const evidence = result.report.evidence.map((item) => item.description).join(" ");
      expect(evidence).toContain("ping_host");
      expect(evidence).toContain('"reachable":false');
      expect(evidence).toContain("get_active_alerts");
      expect(evidence).toContain("alert-ap-02-offline");
      expect(result.report.diagnosis).toContain("ap-02");
      expect(result.report.diagnosis.toLowerCase()).toContain("offline");
    } finally {
      await client.close();
    }
  }, 20000);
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
          return json({ action: "execute", agentId: "network-agent", reason: "Verificar se ap-02 responde." });
        }
        if (plannerCalls === 2) {
          return json({ action: "execute", agentId: "infrastructure-agent", reason: "Ler os alertas do access point." });
        }
        return json({ action: "finish", reason: "Ping e alertas já foram coletados." });
      }
      if (instruction.includes("Network Agent")) {
        return agentTurn(params, "ping_host", { device_id: "ap-02" }, "Ping de ap-02 consultado.");
      }
      if (instruction.includes("Infrastructure Agent")) {
        return agentTurn(params, "get_active_alerts", { device_id: "ap-02" }, "Alertas de ap-02 consultados.");
      }
      const evidence = readToolEvidence(params.prompt);
      const offline = params.prompt.includes('"reachable":false') && params.prompt.includes("ap-02");
      return json({
        diagnosis: offline ? "ap-02 está offline e inalcançável." : "Evidência insuficiente.",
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
    evidence: [],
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
