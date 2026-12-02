import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { AIProviderError, type AIProvider, type GenerateParams } from "@agentops/ai-provider";
import { describe, expect, it } from "vitest";

import { investigationLimits, type InvestigationLimits } from "../config/investigation-limits.js";
import type { ToolExecutor } from "../tools/tool-executor.js";
import { createDefaultOrchestrator } from "./agent-orchestrator.js";

const limits: InvestigationLimits = { ...investigationLimits, maxAgents: 5, maxIterations: 6 };

describe("ciclo de investigação", () => {
  it("seleciona o network-agent para conectividade", async () => {
    const calls: GenerateParams[] = [];
    const result = await createDefaultOrchestrator(scriptedProvider(calls, [
      planner("execute", "network-agent", "Connectivity analysis is required."),
      agentResult("Potential connectivity issue identified.", []),
      planner("finish", undefined, "A análise de rede cobre a solicitação."),
      diagnostic("Hipótese de instabilidade de gateway, sem evidência."),
    ])).run("Explain intermittent network connectivity.");

    expect(result.executedAgents).toEqual(["network-agent", "diagnostic-agent"]);
    expect(result.selectedAgent).toBe("diagnostic-agent");
    expect(result.answer).toContain("gateway");
    expect(result.report.evidence).toEqual([]);
    expect(result.report.hypotheses).not.toContain("Potential connectivity issue identified.");
    expect(result.report.issues[0]?.kind).toBe("inference");
    expect(result.trace.investigationId).toBe(result.report.investigationId);
    expect(result.trace.decisions.map((decision) => decision.action)).toEqual(["execute", "finish"]);
    expect(result.trace.decisions[0]?.reason).toContain("Connectivity");
    expect(result.trace.stopReason).toContain("Nenhuma evidência foi coletada.");
    expect(result.status).toBe("inconclusive");
  });

  it("seleciona o infrastructure-agent para um problema de servidor", async () => {
    const result = await createDefaultOrchestrator(scriptedProvider([], [
      planner("execute", "infrastructure-agent", "Server capacity analysis is required."),
      agentResult("Potential disk pressure on the office servers.", []),
      planner("finish", undefined, "A análise de infraestrutura cobre a solicitação."),
      diagnostic("Hipótese de capacidade de disco, sem evidência."),
    ])).run("Why are the office servers running out of disk?");

    expect(result.executedAgents).toEqual(["infrastructure-agent", "diagnostic-agent"]);
  });

  it("executa os dois agentes quando o problema envolve rede e servidor", async () => {
    const result = await createDefaultOrchestrator(scriptedProvider([], [
      planner("execute", "network-agent", "Connectivity is part of the report."),
      agentResult("Network path may be unstable.", ["infrastructure-agent"]),
      planner("execute", "infrastructure-agent", "Server capacity is also in scope."),
      agentResult("Servers may be out of disk.", []),
      planner("finish", undefined, "Os dois domínios foram consultados."),
      diagnostic("Há hipóteses de rede e de servidor, sem evidência."),
    ])).run("The office network and servers fail together.");

    expect(result.executedAgents).toEqual(["network-agent", "infrastructure-agent", "diagnostic-agent"]);
  });

  it("executa um segundo agente quando o resultado sugere outra investigação", async () => {
    const calls: GenerateParams[] = [];
    const result = await createDefaultOrchestrator(scriptedProvider(calls, [
      planner("execute", "network-agent", "Start with connectivity."),
      agentResult("Potential connectivity issue identified.", ["infrastructure-agent"]),
      planner("execute", "infrastructure-agent", "The previous agent requested infrastructure analysis."),
      agentResult("Host capacity may contribute.", []),
      planner("finish", undefined, "A investigação sugerida foi feita."),
      diagnostic("A segunda investigação foi incorporada."),
    ])).run("Explain intermittent network connectivity.");

    expect(result.executedAgents).toEqual(["network-agent", "infrastructure-agent", "diagnostic-agent"]);
    expect(calls[2]?.prompt).toContain("Potential connectivity issue identified.");
  });

  it("rejeita um agente inexistente e encerra com relatório", async () => {
    const calls: GenerateParams[] = [];
    const result = await createDefaultOrchestrator(scriptedProvider(calls, [
      planner("execute", "does-not-exist", "Try an unknown specialist."),
      planner("finish", undefined, "Não há outro agente válido."),
      diagnostic("A decisão inválida foi rejeitada."),
    ])).run("Explain intermittent network connectivity.");

    expect(result.status).toBe("inconclusive");
    expect(result.executedAgents).toEqual(["diagnostic-agent"]);
    expect(result.report.diagnosis).toContain("rejeitada");
    expect(calls.some((call) => call.systemInstruction?.includes("Network Agent"))).toBe(false);
  });

  it("encerra quando o limite de agentes é atingido", async () => {
    const calls: GenerateParams[] = [];
    const result = await createDefaultOrchestrator(
      scriptedProvider(calls, [
        planner("execute", "network-agent", "Keep investigating."),
        agentResult("Still a hypothesis.", ["infrastructure-agent"]),
        diagnostic("Encerrada pelo limite de execução."),
      ]),
      { ...limits, maxAgents: 1 },
    ).run("Explain intermittent network connectivity.");

    expect(result.stopReason).toContain("Limite de agentes");
    expect(result.executedAgents).toEqual(["network-agent", "diagnostic-agent"]);
    expect(calls).toHaveLength(3);
  });

  it("informa incerteza quando não há evidências", async () => {
    const result = await createDefaultOrchestrator(scriptedProvider([], [
      planner("execute", "network-agent", "Connectivity analysis is required."),
      agentResult("Potential gateway instability.", [], ["No actual gateway metrics were available."]),
      planner("finish", undefined, "Não há mais agentes úteis."),
      diagnostic("Diagnóstico provisório."),
    ])).run("Explain intermittent network connectivity.");

    expect(result.report.evidence).toEqual([]);
    expect(result.report.limitations).toContain("Nenhuma evidência foi coletada. Os achados permanecem hipóteses.");
    expect(result.report.hypotheses).toContain("No actual gateway metrics were available.");
    expect(result.stopReason).toContain("Nenhuma evidência foi coletada.");
  });

  it("monta o relatório sem o modelo quando a falha acontece depois do primeiro agente", async () => {
    let calls = 0;
    const provider: AIProvider = {
      id: "fake",
      model: "fake-model",
      async generate() {
        calls += 1;
        if (calls === 1) {
          return {
            text: JSON.stringify({ action: "execute", agentId: "network-agent", reason: "Começar pela rede." }),
            provider: "fake",
            model: "fake-model",
          };
        }
        if (calls === 2) {
          return {
            text: JSON.stringify({
              status: "success",
              summary: "Hipótese de gateway.",
              findings: [{ description: "Hipótese de gateway.", confidence: 0.4 }],
              evidence: [],
              uncertainties: [],
              suggestedNextAgents: [],
            }),
            provider: "fake",
            model: "fake-model",
          };
        }
        throw new AIProviderError("O Gemini está indisponível.", "unavailable");
      },
    };

    const result = await createDefaultOrchestrator(provider).run("Explain intermittent network connectivity.");

    expect(result.executedAgents).toEqual(["network-agent"]);
    expect(result.selectedAgent).toBe("network-agent");
    expect(result.status).toBe("inconclusive");
    expect(result.report.limitations[0]).toContain("sem uma nova chamada");
  });

  it("registra falha de ferramenta sem concluir a investigação", async () => {
    const prompts: string[] = [];
    const executor: ToolExecutor = {
      async listTools() {
        return [{ name: "get_device_status", description: "status", inputSchema: { type: "object" } }];
      },
      async execute() {
        return {
          status: "error",
          result: { code: "device_not_found", device_id: "missing" },
          errorMessage: "ausente",
        };
      },
    };
    let plannerCalls = 0;
    const provider: AIProvider = {
      id: "fake",
      model: "fake-model",
      async generate(params) {
        prompts.push(params.prompt);
        if (params.systemInstruction?.includes("Investigation planner")) {
          plannerCalls += 1;
          const decision =
            plannerCalls === 1
              ? planner("execute", "infrastructure-agent", "Ver o dispositivo.")
              : planner("finish", undefined, "Encerrar.");
          return { text: decision, provider: "fake", model: "fake-model" };
        }
        if (params.tools !== undefined) {
          if (!params.messages?.some((message) => message.role === "tool")) {
            return {
              text: "",
              toolCalls: [{ name: "get_device_status", arguments: { device_id: "missing" } }],
              provider: "fake",
              model: "fake-model",
            };
          }
          return { text: "sem novas ferramentas", provider: "fake", model: "fake-model" };
        }
        if (params.systemInstruction?.includes("Diagnostic")) {
          return { text: diagnostic("Falha rastreada."), provider: "fake", model: "fake-model" };
        }
        return { text: agentResult("Dispositivo ausente.", []), provider: "fake", model: "fake-model" };
      },
    };

    const result = await createDefaultOrchestrator(provider, undefined, executor).run("Status do missing");

    expect(result.status).toBe("inconclusive");
    expect(prompts.some((prompt) => prompt.includes("device_not_found") && prompt.includes("get_device_status"))).toBe(
      true,
    );
  });
});

describe("fronteira do SDK", () => {
  it("mantém @google/genai restrito ao GeminiProvider", async () => {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
    const files = (
      await Promise.all([
        collectTypeScript(resolve(repoRoot, "packages/ai-provider/src")),
        collectTypeScript(resolve(repoRoot, "packages/agent-core/src")),
        collectTypeScript(resolve(repoRoot, "apps/api/src")),
      ])
    ).flat();
    const offenders: string[] = [];
    for (const file of files) {
      if (file.endsWith("gemini.provider.ts")) {
        continue;
      }
      const source = await readFile(file, "utf8");
      if (/from ["']@google\/genai["']|import\(["']@google\/genai["']\)/.test(source)) {
        offenders.push(file);
      }
      if (file.includes("agent-core") && /@modelcontextprotocol\//.test(source)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});

function scriptedProvider(calls: GenerateParams[], steps: string[]): AIProvider {
  let index = 0;
  return {
    id: "fake",
    model: "fake-model",
    async generate(params) {
      calls.push(params);
      const text = steps[index] ?? steps.at(-1) ?? "{}";
      index += 1;
      return { text, provider: "fake", model: "fake-model" };
    },
  };
}

function planner(action: "execute" | "finish", agentId: string | undefined, reason: string): string {
  return JSON.stringify({
    action,
    ...(agentId === undefined ? {} : { agentId }),
    reason,
    objective: reason,
  });
}

function agentResult(summary: string, suggestedNextAgents: string[], uncertainties: string[] = []): string {
  return JSON.stringify({
    status: "success",
    summary,
    findings: [{ description: summary, confidence: 0.72 }],
    evidence: [],
    uncertainties,
    suggestedNextAgents,
  });
}

function diagnostic(diagnosis: string): string {
  return JSON.stringify({
    diagnosis,
    evidence: [],
    hypotheses: [],
    limitations: [],
    recommendations: ["Coletar métricas antes de confirmar a hipótese."],
    contradictions: [],
  });
}

async function collectTypeScript(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTypeScript(path)));
    } else if (entry.name.endsWith(".ts")) {
      files.push(path);
    }
  }
  return files;
}
