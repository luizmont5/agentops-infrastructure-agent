import { AIProviderError, type AIProvider, type GenerateParams } from "@agentops/ai-provider";
import { createDefaultOrchestrator, SELECTION_REQUEST_MARKER } from "@agentops/agent-core";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";

const INFRASTRUCTURE_REQUEST = /servidor|server|dispositivo|device|disco|disk|capacidade|capacity|cpu|storage/i;

describe("POST /chat", () => {
  it("seleciona o network-agent para uma pergunta de conectividade", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(routingProvider()) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      payload: {
        message: "Explain the most common causes of intermittent network connectivity.",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      answer: "analysis-by:network-agent",
      selectedAgent: "network-agent",
      provider: "fake",
      model: "fake-model",
    });
    await app.close();
  });

  it("seleciona o infrastructure-agent para servidores e dispositivos", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(routingProvider()) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      payload: {
        message: "Why are the office servers and storage devices running out of capacity?",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      selectedAgent: "infrastructure-agent",
      answer: "analysis-by:infrastructure-agent",
    });
    await app.close();
  });

  it("recusa mensagem vazia com HTTP 400", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(routingProvider()) });

    const empty = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "   " },
    });
    const missing = await app.inject({
      method: "POST",
      url: "/chat",
      payload: {},
    });

    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: "validation" });
    expect(missing.statusCode).toBe(400);
    await app.close();
  });

  it("recusa JSON inválido com HTTP 400", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(routingProvider()) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      headers: { "content-type": "application/json" },
      payload: "{",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "validation" });
    await app.close();
  });

  it("devolve HTTP 503 quando o Gemini está indisponível e mantém a API no ar", async () => {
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
    expect(health.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("devolve HTTP 502 quando o agente selecionado não existe", async () => {
    const provider: AIProvider = {
      id: "fake",
      model: "fake-model",
      async generate() {
        return {
          text: JSON.stringify({ agentId: "does-not-exist" }),
          provider: "fake",
          model: "fake-model",
        };
      },
    };
    const app = createApp({ orchestrator: createDefaultOrchestrator(provider) });
    const response = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { message: "Explain intermittent network connectivity." },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ error: "unknown_agent" });
    await app.close();
  });
});

describe("GET /health", () => {
  it("responde que a API está disponível", async () => {
    const app = createApp({ orchestrator: createDefaultOrchestrator(routingProvider()) });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });
});

function routingProvider(): AIProvider {
  return {
    id: "fake",
    model: "fake-model",
    async generate(params: GenerateParams) {
      if (params.responseFormat === "json") {
        const request = params.prompt.split(SELECTION_REQUEST_MARKER).at(-1) ?? "";
        const agentId = INFRASTRUCTURE_REQUEST.test(request) ? "infrastructure-agent" : "network-agent";
        return { text: JSON.stringify({ agentId }), provider: "fake", model: "fake-model" };
      }
      const agentId = params.systemInstruction?.includes("Infrastructure Agent")
        ? "infrastructure-agent"
        : "network-agent";
      return { text: `analysis-by:${agentId}`, provider: "fake", model: "fake-model" };
    },
  };
}
