import type { AIProvider, GenerateParams, GenerateResult, ModelToolCall } from "@agentops/ai-provider";
import { createDefaultOrchestrator, type InvestigationResult } from "@agentops/agent-core";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { McpToolExecutor } from "./mcp/mcp-tool-executor.js";
import { resolveMcpLaunch, StdioMcpClient } from "./mcp/stdio-mcp-client.js";

const scenarios = [
  "healthy-network",
  "intermittent-connectivity",
  "device-offline",
  "network-congestion",
  "multiple-incidents",
] as const;

describe("cenários do simulador", () => {
  it("não sustenta incidente quando a rede está saudável", async () => {
    const result = await investigate("healthy-network", "Investigate the current network infrastructure and verify whether there are any issues.");
    const evidence = JSON.stringify(result.report.evidence);
    expect(result.status).toBe("completed");
    expect(result.executedAgents).toContain("network-agent");
    expect(result.executedAgents).toContain("infrastructure-agent");
    expect(evidence).toContain('"utilization":31');
    expect(evidence).toContain('"alerts":[]');
    expect(result.report.diagnosis).toContain("Nenhum problema relevante");
    expect(result.report.diagnosis.toLowerCase()).not.toContain("offline");
    expect(result.report.diagnosis.toLowerCase()).not.toContain("perda");
    expect(result.report.diagnosis.toLowerCase()).not.toContain("congest");
    expect(result.trace.tools.length).toBeGreaterThan(0);
    expect(result.trace.decisions.every((decision) => decision.reason !== "")).toBe(true);
  });

  it("registra perda de pacotes na conectividade intermitente", async () => {
    const result = await investigate("intermittent-connectivity", "Investigate why the network is experiencing intermittent connectivity issues.");
    const evidence = JSON.stringify(result.report.evidence);
    expect(result.executedAgents).toContain("network-agent");
    expect(evidence).toContain('"packet_loss_percent":12');
    expect(evidence).toContain('"errors":40');
    expect(evidence).toContain('"discards":18');
    expect(evidence).toContain("alert-switch-02-loss");
    expect(result.report.diagnosis.toLowerCase()).toContain("perda");
    expect(result.report.possibleCauses.join(" ")).toContain("não está confirmada");
    expect(result.report.issues.every((issue) => issue.kind === "inference")).toBe(true);
  });

  it("identifica o access point offline sem inventar a causa física", async () => {
    const result = await investigate("device-offline", "Investigate why an access point is unavailable.");
    const evidence = JSON.stringify(result.report.evidence);
    expect(result.executedAgents).toContain("infrastructure-agent");
    expect(evidence).toContain('"reachable":false');
    expect(evidence).toContain('"status":"offline"');
    expect(evidence).toContain("alert-ap-02-offline");
    expect(result.report.diagnosis).toContain("ap-02");
    expect(result.report.diagnosis.toLowerCase()).toContain("offline");
    expect(result.report.missingEvidence.join(" ")).toContain("causa física");
    expect(result.report.evidence.every((item) => item.toolName !== undefined && item.result !== undefined)).toBe(true);
  });

  it("identifica congestionamento a partir das métricas reais", async () => {
    const result = await investigate("network-congestion", "Investigate possible network congestion.");
    const evidence = JSON.stringify(result.report.evidence);
    expect(evidence).toContain('"utilization":96');
    expect(evidence).toContain('"cpu_usage":91');
    expect(evidence).toContain('"memory_usage":88');
    expect(evidence).toContain('"rtt_ms":48');
    expect(evidence).toContain("alert-server-01-congestion");
    expect(result.report.recommendations.join(" ")).toContain("server-01");
    expect(result.report.recommendations.join(" ")).toContain("eth0");
    expect(result.report.diagnosis.toLowerCase()).toContain("congest");
  });

  it("reúne os incidentes simultâneos e preserva contradição", async () => {
    const result = await investigate("multiple-incidents", "Investigate the current infrastructure and identify all relevant issues.");
    const evidence = JSON.stringify(result.report.evidence);
    expect(evidence).toContain('"reachable":false');
    expect(evidence).toContain('"packet_loss_percent":12');
    expect(evidence).toContain('"utilization":96');
    expect(result.report.diagnosis).toContain("ap-02");
    expect(result.report.diagnosis).toContain("switch-02");
    expect(result.report.diagnosis).toContain("server-01");
    expect(result.report.contradictions.join(" ")).toContain("ap-02");
    expect(result.trace.investigationId).toBe(result.report.investigationId);
    expect(result.report.incident).toContain("all relevant issues");
  });

  it("preserva argumento inválido sem fabricar um incidente", async () => {
    const result = await runScenario("healthy-network", "Investigue o dispositivo informado.", (instruction, params) => {
      if (instruction.includes("Investigation planner")) {
        if (params.prompt.includes("network-agent (")) {
          return json({ action: "finish", reason: "A ferramenta recusou o argumento." });
        }
        return json({ action: "execute", agentId: "network-agent", reason: "Validar o dispositivo informado." });
      }
      if (instruction.includes("Network Agent")) {
        return toolThenSummary(params, [{ name: "ping_host", arguments: { device_id: "" } }], "A ferramenta recusou o argumento.");
      }
      return json({
        summary: "Evidência insuficiente.",
        diagnosis: "Evidência insuficiente para identificar um incidente.",
        possibleCauses: [],
        contradictions: [],
        missingEvidence: ["O argumento da ferramenta foi rejeitado."],
        recommendations: [],
        limitations: [],
      });
    });

    expect(result.status).toBe("inconclusive");
    expect(result.report.evidence.some((item) => item.status === "error")).toBe(true);
    expect(JSON.stringify(result.report.evidence).toLowerCase()).toMatch(/device_id|invalid|expected|too_small|error/);
    expect(result.report.diagnosis.toLowerCase()).not.toContain("offline");
    expect(result.report.recommendations[0]).toContain("Coletar evidências");
  });

  it("registra a queda do MCP e deixa a API sem readiness", async () => {
    const client = openClient("healthy-network");
    await client.connect();
    const app = createApp({
      orchestrator: createDefaultOrchestrator(scripted(() => json({ action: "finish", reason: "sem chamada" }))),
      mcpStatus: () => (client.connected ? "up" : "down"),
    });
    try {
      const pid = client.childPid;
      expect(pid).toEqual(expect.any(Number));
      process.kill(pid!, "SIGTERM");
      await waitUntilDisconnected(client);

      const ready = await app.inject({ method: "GET", url: "/ready" });
      const health = await app.inject({ method: "GET", url: "/health" });
      expect(ready.statusCode).toBe(503);
      expect(ready.json()).toEqual({ status: "not_ready", mcp: "down" });
      expect(health.statusCode).toBe(200);
      expect(health.json()).toEqual({ status: "ok", mcp: "down" });

      const result = await createDefaultOrchestrator(
        scripted((instruction, params) => {
          if (instruction.includes("Investigation planner")) {
            return plannerStep(params, "network-agent");
          }
          if (instruction.includes("Network Agent")) {
            return toolThenSummary(params, [{ name: "ping_host", arguments: { device_id: "router-01" } }], "Ferramenta indisponível.");
          }
          return json({
            summary: "Evidência insuficiente.",
            diagnosis: "Evidência insuficiente para identificar um incidente.",
            possibleCauses: [],
            contradictions: [],
            missingEvidence: ["O servidor MCP desconectou antes de devolver evidência verificada."],
            recommendations: [],
            limitations: [],
          });
        }),
        undefined,
        new McpToolExecutor(client),
      ).run("Investigate why an access point is unavailable.");

      expect(result.status).toBe("inconclusive");
      expect(result.report.evidence.some((item) => item.status === "error")).toBe(true);
      expect(result.report.diagnosis.toLowerCase()).not.toContain("offline");
      expect(client.connected).toBe(false);
    } finally {
      await app.close();
      await client.close();
    }
  });
});

async function investigate(scenario: (typeof scenarios)[number], message: string): Promise<InvestigationResult> {
  return runScenario(scenario, message, (instruction, params) => {
    if (instruction.includes("Investigation planner")) {
      return plannerStep(params, nextAgent(params.prompt));
    }
    if (instruction.includes("Network Agent")) {
      return toolThenSummary(params, networkCalls(scenario), "Consulta de rede registrada.");
    }
    if (instruction.includes("Infrastructure Agent")) {
      return toolThenSummary(params, infrastructureCalls(scenario), "Consulta de infraestrutura registrada.");
    }
    return groundedDiagnosis(params.prompt);
  });
}

async function runScenario(
  scenario: (typeof scenarios)[number],
  message: string,
  respond: (instruction: string, params: GenerateParams) => GenerateResult,
): Promise<InvestigationResult> {
  const client = openClient(scenario);
  await client.connect();
  try {
    return await createDefaultOrchestrator(scripted(respond), undefined, new McpToolExecutor(client)).run(message);
  } finally {
    await client.close();
  }
}

function openClient(scenario: string): StdioMcpClient {
  return new StdioMcpClient({
    ...resolveMcpLaunch(),
    timeoutMs: 15_000,
    env: { INFRA_SOURCE: "simulator", INFRA_SCENARIO: scenario },
  });
}

function scripted(respond: (instruction: string, params: GenerateParams) => GenerateResult): AIProvider {
  return {
    id: "fake",
    model: "fake-model",
    async generate(params) {
      return respond(params.systemInstruction ?? "", params);
    },
  };
}

function plannerStep(params: GenerateParams, agentId: string | undefined): GenerateResult {
  const networkDone = params.prompt.includes("network-agent (");
  const infrastructureDone = params.prompt.includes("infrastructure-agent (");
  if (!networkDone && agentId !== undefined) {
    return json({ action: "execute", agentId: "network-agent", reason: "A solicitação pede evidência de rede." });
  }
  if (!infrastructureDone) {
    return json({ action: "execute", agentId: "infrastructure-agent", reason: "A solicitação pede evidência dos dispositivos." });
  }
  return json({ action: "finish", reason: "As consultas planejadas foram executadas." });
}

function nextAgent(prompt: string): string | undefined {
  if (!prompt.includes("network-agent (")) {
    return "network-agent";
  }
  if (!prompt.includes("infrastructure-agent (")) {
    return "infrastructure-agent";
  }
  return undefined;
}

function networkCalls(scenario: (typeof scenarios)[number]): ModelToolCall[] {
  if (scenario === "multiple-incidents") {
    return [
      call("ping_host", { device_id: "ap-02" }),
      call("get_interface_metrics", { device_id: "switch-02", interface_name: "Gi1/0/1" }),
      call("get_interface_metrics", { device_id: "server-01", interface_name: "eth0" }),
    ];
  }
  if (scenario === "intermittent-connectivity") {
    return [call("get_interface_metrics", { device_id: "switch-02", interface_name: "Gi1/0/1" })];
  }
  if (scenario === "device-offline") {
    return [call("ping_host", { device_id: "ap-02" })];
  }
  if (scenario === "network-congestion") {
    return [call("ping_host", { device_id: "server-01" }), call("get_interface_metrics", { device_id: "server-01", interface_name: "eth0" })];
  }
  return [call("get_interface_metrics", { device_id: "server-01", interface_name: "eth0" }), call("get_network_topology", {})];
}

function infrastructureCalls(scenario: (typeof scenarios)[number]): ModelToolCall[] {
  if (scenario === "device-offline" || scenario === "multiple-incidents") {
    return [call("get_device_status", { device_id: "ap-02" }), call("get_active_alerts", { device_id: "ap-02" })];
  }
  if (scenario === "network-congestion") {
    return [call("get_device_status", { device_id: "server-01" }), call("get_active_alerts", { device_id: "server-01" })];
  }
  if (scenario === "intermittent-connectivity") {
    return [call("get_active_alerts", { device_id: "switch-02" })];
  }
  return [call("get_active_alerts", {}), call("get_device_status", { device_id: "router-01" })];
}

function call(name: string, args: Record<string, unknown>): ModelToolCall {
  return { name, arguments: args };
}

function toolThenSummary(params: GenerateParams, calls: ModelToolCall[], summary: string): GenerateResult {
  if (params.tools !== undefined && !params.messages?.some((message) => message.role === "tool")) {
    return { text: "", provider: "fake", model: "fake-model", toolCalls: calls };
  }
  if (params.tools !== undefined) {
    return { text: "sem novas ferramentas", provider: "fake", model: "fake-model" };
  }
  return json({
    status: "success",
    summary,
    findings: [{ description: summary, confidence: 0.7 }],
    evidence: [],
    uncertainties: [],
    suggestedNextAgents: [],
  });
}

function groundedDiagnosis(prompt: string): GenerateResult {
  const loss = prompt.includes('"packet_loss_percent":12');
  const offline = prompt.includes('"status":"offline"') || prompt.includes('"reachable":false');
  const congestion = prompt.includes('"utilization":96');
  const parts: string[] = [];
  if (offline) {
    parts.push("ap-02 está offline na evidência observada.");
  }
  if (loss) {
    parts.push("switch-02 Gi1/0/1 registra perda de pacotes.");
  }
  if (congestion) {
    parts.push("server-01 eth0 apresenta congestionamento.");
  }
  const diagnosis = parts.length === 0 ? "Nenhum problema relevante foi identificado na evidência disponível." : parts.join(" ");
  return json({
    summary: diagnosis,
    diagnosis,
    possibleCauses: loss ? ["A causa além dos contadores observados não está confirmada."] : [],
    contradictions: offline && loss && congestion ? ["Uma inferência tratou ap-02 como online, em conflito com o status offline observado."] : [],
    missingEvidence: offline ? ["O simulador não registra a causa física da indisponibilidade."] : [],
    recommendations: congestion ? ["Verificar a utilização de server-01 eth0 antes de ampliar a capacidade."] : ["Nenhuma ação corretiva é sustentada pela evidência atual."],
    limitations: [],
  });
}

function json(value: unknown): GenerateResult {
  return { text: JSON.stringify(value), provider: "fake", model: "fake-model" };
}

async function waitUntilDisconnected(client: StdioMcpClient): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!client.connected) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("o cliente MCP continuou conectado após o encerramento do processo");
}
