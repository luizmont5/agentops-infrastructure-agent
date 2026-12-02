import { describe, expect, it } from "vitest";

import { AIProviderError } from "../types/ai-provider.js";
import { GeminiProvider, readModelToolCalls, toFunctionDeclarations, toGeminiContents } from "./gemini.provider.js";

describe("GeminiProvider", () => {
  it("reporta chave ausente sem chamar a API", async () => {
    const provider = new GeminiProvider({ env: {} });

    await expect(provider.generate({ prompt: "ping" })).rejects.toBeInstanceOf(AIProviderError);
    await expect(provider.generate({ prompt: "ping" })).rejects.toMatchObject({
      code: "configuration",
    });
    expect(provider.id).toBe("gemini");
    expect(provider.model).toBe("gemini-3.8-flash");
  });

  it("usa o modelo informado nas opções", () => {
    const provider = new GeminiProvider({
      env: { GEMINI_MODEL: "gemini-3.8-flash" },
      model: "custom-model",
    });

    expect(provider.model).toBe("custom-model");
  });

  it("mapeia definições e chamadas de ferramenta sem tipos do SDK no contrato", () => {
    const declarations = toFunctionDeclarations([
      { name: "ping_host", description: "ping", inputSchema: { type: "object" } },
    ]);
    expect(declarations[0]).toMatchObject({ name: "ping_host", description: "ping" });

    const contents = toGeminiContents({
      prompt: "ignored",
      messages: [
        { role: "user", text: "investigue" },
        { role: "model", toolCalls: [{ name: "ping_host", arguments: { device_id: "router-01" } }] },
        { role: "tool", toolName: "ping_host", toolResult: { status: "ok" } },
      ],
    });
    expect(Array.isArray(contents)).toBe(true);

    const calls = readModelToolCalls({
      functionCalls: [{ id: "1", name: "ping_host", args: { device_id: "router-01" } }],
    } as never);
    expect(calls).toEqual([{ id: "1", name: "ping_host", arguments: { device_id: "router-01" } }]);

    const signed = readModelToolCalls({
      candidates: [
        {
          content: {
            parts: [
              {
                functionCall: { name: "get_network_topology", args: {} },
                thoughtSignature: "sig-2",
              },
            ],
          },
        },
      ],
    } as never);
    expect(signed[0]?.thoughtSignature).toBe("sig-2");
    const echoed = toGeminiContents({
      prompt: "ignored",
      messages: [{ role: "model", toolCalls: signed }],
    });
    expect(JSON.stringify(echoed)).toContain("sig-2");
  });

  it("trata HTTP 429 como indisponibilidade sem produzir diagnóstico", async () => {
    const provider = new GeminiProvider({
      apiKey: "test-key",
      generateContent: async () => {
        throw { status: 429, message: "quota exceeded" };
      },
    });

    await expect(provider.generate({ prompt: "Investigar ap-02" })).rejects.toMatchObject({
      name: "AIProviderError",
      code: "unavailable",
      message: "O Gemini está indisponível.",
    });
  });
});
