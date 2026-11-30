import { AIProviderError, type AIProvider } from "@agentops/ai-provider";
import { createDefaultOrchestrator, investigationLimits } from "@agentops/agent-core";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";

describe("POST /chat", () => {
  it("devolve o diagnóstico e o relatório da investigação", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(successfulProvider()) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "Explain intermittent network connectivity." },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      answer: "Hipótese de conectividade, sem evidência.",
      selectedAgent: "diagnostic-agent",
      provider: "fake",
      model: "fake-model",
      executedAgents: ["network-agent", "diagnostic-agent"],
      status: "inconclusive",
    });
    expect(response.json().report.evidence).toEqual([]);
    await app.close();
  });

  it("recusa mensagem vazia ou longa demais com HTTP 400", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(successfulProvider()) });
    const empty = await app.inject({ method: "POST", url: "/chat", payload: { message: "   " } });
    const missing = await app.inject({ method: "POST", url: "/chat", payload: {} });
    const huge = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "a".repeat(investigationLimits.maxMessageLength + 1) },
    });

    expect(empty.statusCode).toBe(400);
    expect(missing.statusCode).toBe(400);
    expect(huge.statusCode).toBe(400);
    expect(huge.json()).toMatchObject({ error: "validation" });
    await app.close();
  });

  it("devolve HTTP 503 quando o Gemini cai antes de qualquer agente", async () => {
    const provider: AIProvider = {
      id: "gemini",
      model: "gemini-3.8-flash",
      async generate() {
        throw new AIProviderError("O Gemini está indisponível.", "unavailable");
      },
    };
    const app = createApp({ orchestrator: createDefaultOrchestrator(provider) });
    const chat = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "Explain intermittent network connectivity." },
    });
    const health = await app.inject({ method: "GET", url: "/health" });

    expect(chat.statusCode).toBe(503);
    expect(chat.json()).toMatchObject({ error: "unavailable" });
    expect(health.statusCode).toBe(200);
    await app.close();
  });

  it("devolve HTTP 504 quando a chamada ao modelo estoura o tempo", async () => {
    const provider: AIProvider = {
      id: "gemini",
      model: "gemini-3.8-flash",
      async generate() {
        throw new AIProviderError("A chamada ao Gemini excedeu o tempo limite.", "timeout");
      },
    };
    const app = createApp({ orchestrator: createDefaultOrchestrator(provider) });
    const chat = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "Explain intermittent network connectivity." },
    });

    expect(chat.statusCode).toBe(504);
    expect(chat.json()).toMatchObject({ error: "timeout" });
    await app.close();
  });

  it("recusa JSON inválido com HTTP 400", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(successfulProvider()) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      headers: { "content-type": "application/json" },
      payload: "{",
    });

    expect(response.statusCode).toBe(400);
    await app.close();
  });
});

describe("GET /health", () => {
  it("responde 503 em /ready enquanto o MCP está fora", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(successfulProvider()) });
    const ready = await app.inject({ method: "GET", url: "/ready" });
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toEqual({ status: "not_ready", mcp: "down" });
    await app.close();
  });

  it("responde ready quando o MCP está conectado", async () => {
    const app = createApp({
      orchestrator: createDefaultOrchestrator(successfulProvider()),
      mcpStatus: () => "up",
    });
    const ready = await app.inject({ method: "GET", url: "/ready" });
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(ready.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: "ok", mcp: "up" });
    await app.close();
  });

  it("responde que a API está disponível", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(successfulProvider()) });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", mcp: "down" });
    await app.close();
  });
});

function successfulProvider(): AIProvider {
  const steps = [
    JSON.stringify({ action: "execute", agentId: "network-agent", reason: "Connectivity analysis is required." }),
    JSON.stringify({
      status: "success",
      summary: "Potential connectivity issue identified.",
      findings: [{ description: "Potential connectivity issue identified.", confidence: 0.72 }],
      evidence: [],
      uncertainties: ["No metrics were available."],
      suggestedNextAgents: [],
    }),
    JSON.stringify({ action: "finish", reason: "A análise de rede cobre a solicitação." }),
    JSON.stringify({
      diagnosis: "Hipótese de conectividade, sem evidência.",
      evidence: [],
      hypotheses: [],
      limitations: [],
      recommendations: [],
      contradictions: [],
    }),
  ];
  let index = 0;
  return {
    id: "fake",
    model: "fake-model",
    async generate() {
      const text = steps[index] ?? "{}";
      index += 1;
      return { text, provider: "fake", model: "fake-model" };
    },
  };
}
