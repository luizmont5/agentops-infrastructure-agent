import { GeminiProvider } from "@agentops/ai-provider";
import { createDefaultOrchestrator } from "@agentops/agent-core";
import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";

loadEnv({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env"),
});

const hasKey = process.env.GEMINI_API_KEY !== undefined && process.env.GEMINI_API_KEY.trim() !== "";

describe.skipIf(!hasKey)("Gemini ao vivo", () => {
  it(
    "responde a uma chamada curta",
    async () => {
      const provider = new GeminiProvider();
      const result = await provider.generate({
        prompt: "Reply with the single word pong.",
      });

      expect(result.provider).toBe("gemini");
      expect(result.model).toBe(process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash");
      expect(result.text.length).toBeGreaterThan(0);
    },
    60_000,
  );

  it(
    "escolhe o network-agent em POST /chat",
    async () => {
      const app = createApp({
        orchestrator: createDefaultOrchestrator(new GeminiProvider()),
      });
      const response = await app.inject({
        method: "POST",
        url: "/chat",
        payload: {
          message: "Explain the most common causes of intermittent network connectivity.",
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json() as {
        answer: string;
        selectedAgent: string;
        executedAgents: string[];
        provider: string;
        model: string;
      };
      expect(body.selectedAgent).toBe("diagnostic-agent");
      expect(body.executedAgents).toContain("network-agent");
      expect(body.provider).toBe("gemini");
      expect(body.model).toBe(process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash");
      expect(body.answer.length).toBeGreaterThan(0);
      await app.close();
    },
    300_000,
  );
});
