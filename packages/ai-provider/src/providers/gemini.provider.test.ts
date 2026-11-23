import { describe, expect, it } from "vitest";

import { AIProviderError } from "../types/ai-provider.js";
import { GeminiProvider } from "./gemini.provider.js";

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
});
