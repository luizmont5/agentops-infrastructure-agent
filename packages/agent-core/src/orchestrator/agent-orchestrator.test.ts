import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { AIProvider, GenerateParams } from "@agentops/ai-provider";
import { describe, expect, it } from "vitest";

import { createDefaultOrchestrator, OrchestratorError, SELECTION_REQUEST_MARKER } from "./agent-orchestrator.js";

const INFRASTRUCTURE_REQUEST = /servidor|server|dispositivo|device|disco|disk|capacidade|capacity|cpu|storage/i;

describe("AgentOrchestrator", () => {
  it("rejeita um agente que não existe no registry e não o executa", async () => {
    const calls: GenerateParams[] = [];
    const provider: AIProvider = {
      id: "fake",
      model: "fake-model",
      async generate(params) {
        calls.push(params);
        return {
          text: JSON.stringify({ agentId: "does-not-exist" }),
          provider: "fake",
          model: "fake-model",
        };
      },
    };

    const orchestrator = createDefaultOrchestrator(provider);
    const error = await orchestrator.run("Why is the office network intermittent?").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OrchestratorError);
    expect(error).toMatchObject({ code: "unknown_agent" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.responseFormat).toBe("json");
  });

  it("executa o network-agent quando a solicitação é de conectividade", async () => {
    const orchestrator = createDefaultOrchestrator(routingProvider());
    const result = await orchestrator.run("Explain the most common causes of intermittent network connectivity.");

    expect(result.selectedAgent).toBe("network-agent");
    expect(result.answer).toBe("analysis-by:network-agent");
    expect(result.provider).toBe("fake");
    expect(result.model).toBe("fake-model");
  });

  it("executa o infrastructure-agent quando a solicitação é de servidores e dispositivos", async () => {
    const orchestrator = createDefaultOrchestrator(routingProvider());
    const result = await orchestrator.run("Why are the office servers and storage devices running out of capacity?");

    expect(result.selectedAgent).toBe("infrastructure-agent");
    expect(result.answer).toBe("analysis-by:infrastructure-agent");
  });
});

function routingProvider(): AIProvider {
  return {
    id: "fake",
    model: "fake-model",
    async generate(params) {
      if (params.responseFormat === "json") {
        const request = params.prompt.split(SELECTION_REQUEST_MARKER).at(-1) ?? "";
        const agentId = INFRASTRUCTURE_REQUEST.test(request) ? "infrastructure-agent" : "network-agent";
        return {
          text: JSON.stringify({ agentId }),
          provider: "fake",
          model: "fake-model",
        };
      }

      const agentId = params.systemInstruction?.includes("Infrastructure Agent")
        ? "infrastructure-agent"
        : "network-agent";
      return {
        text: `analysis-by:${agentId}`,
        provider: "fake",
        model: "fake-model",
      };
    },
  };
}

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

    const offenders = [];
    for (const file of files) {
      if (file.endsWith("gemini.provider.ts")) {
        continue;
      }
      const source = await readFile(file, "utf8");
      if (/from ["']@google\/genai["']|import\(["']@google\/genai["']\)/.test(source)) {
        offenders.push(file);
      }
    }

    expect(offenders).toEqual([]);
  });
});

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
