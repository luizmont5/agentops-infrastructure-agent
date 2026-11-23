import { randomUUID } from "node:crypto";

import { AIProviderError, type AIProvider, type GenerateResult } from "@agentops/ai-provider";

import { InfrastructureAgent } from "../agents/infrastructure-agent.js";
import { NetworkAgent } from "../agents/network-agent.js";
import { AgentPool } from "../pool/agent-pool.js";
import { AgentRegistry } from "../registry/agent-registry.js";
import type { BaseAgent } from "../agents/base-agent.js";
import type { InvestigationContext, InvestigationResult, InvestigationRunner } from "../types/agent.js";

export const SELECTION_REQUEST_MARKER = "User request:\n";

export type OrchestratorErrorCode = "unknown_agent" | "execution_failed";

export class OrchestratorError extends Error {
  readonly code: OrchestratorErrorCode;

  constructor(message: string, code: OrchestratorErrorCode, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OrchestratorError";
    this.code = code;
  }
}

export interface OrchestratorDependencies {
  pool: AgentPool;
  registry: AgentRegistry;
  provider: AIProvider;
}

export class AgentOrchestrator implements InvestigationRunner {
  private readonly pool: AgentPool;
  private readonly registry: AgentRegistry;
  private readonly provider: AIProvider;

  constructor(dependencies: OrchestratorDependencies) {
    this.pool = dependencies.pool;
    this.registry = dependencies.registry;
    this.provider = dependencies.provider;
  }

  async run(message: string): Promise<InvestigationResult> {
    const context: InvestigationContext = {
      requestId: randomUUID(),
      message,
      startedAt: new Date().toISOString(),
    };
    const available = this.pool.listAvailable();
    if (available.length === 0) {
      throw new OrchestratorError("Nenhum agente está disponível na pool.", "execution_failed");
    }

    const agentId = await this.selectAgent(available, message);
    const agent = this.requireAgent(agentId);
    const execution = await this.executeAgent(agent, context);

    return {
      answer: execution.answer,
      selectedAgent: execution.agentId,
      provider: execution.provider,
      model: execution.model,
    };
  }

  private async selectAgent(available: readonly BaseAgent[], message: string): Promise<string> {
    const catalog = available
      .map((agent) => `- id: ${agent.id}\n  name: ${agent.name}\n  description: ${agent.description}`)
      .join("\n");
    const result = await this.generate({
      systemInstruction: [
        "You route an infrastructure investigation to exactly one registered agent.",
        "Return JSON with the agentId of the single best agent.",
        "Choose only an id from the catalog.",
      ].join("\n"),
      prompt: ["Agents:", catalog, "", SELECTION_REQUEST_MARKER + message].join("\n"),
      responseFormat: "json",
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["agentId"],
        properties: {
          agentId: {
            type: "string",
            enum: available.map((agent) => agent.id),
          },
        },
      },
    });

    return parseAgentId(result.text);
  }

  private requireAgent(agentId: string): BaseAgent {
    if (!this.registry.has(agentId)) {
      throw new OrchestratorError(`Agente selecionado não está registrado: ${agentId}`, "unknown_agent");
    }
    const agent = this.registry.get(agentId);
    if (agent === undefined) {
      throw new OrchestratorError(`Agente selecionado não está registrado: ${agentId}`, "unknown_agent");
    }
    return agent;
  }

  private async executeAgent(agent: BaseAgent, context: InvestigationContext) {
    try {
      return await agent.execute(context, this.provider);
    } catch (error) {
      if (error instanceof AIProviderError || error instanceof OrchestratorError) {
        throw error;
      }
      throw new OrchestratorError("A execução do agente falhou.", "execution_failed", { cause: error });
    }
  }

  private async generate(params: Parameters<AIProvider["generate"]>[0]): Promise<GenerateResult> {
    try {
      return await this.provider.generate(params);
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      throw new OrchestratorError("A seleção do agente falhou.", "execution_failed", { cause: error });
    }
  }
}

export function createDefaultOrchestrator(provider: AIProvider): AgentOrchestrator {
  const registry = new AgentRegistry();
  registry.register(new NetworkAgent());
  registry.register(new InfrastructureAgent());
  return new AgentOrchestrator({
    pool: new AgentPool(registry),
    registry,
    provider,
  });
}

function parseAgentId(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch (cause) {
    throw new OrchestratorError("A seleção do agente não veio em JSON válido.", "execution_failed", { cause });
  }

  if (typeof parsed !== "object" || parsed === null || !("agentId" in parsed) || typeof parsed.agentId !== "string") {
    throw new OrchestratorError("A seleção do agente não informou agentId.", "execution_failed");
  }

  const agentId = parsed.agentId.trim();
  if (agentId === "") {
    throw new OrchestratorError("A seleção do agente não informou agentId.", "execution_failed");
  }
  return agentId;
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    return trimmed;
  }
  const match = trimmed.match(/\{[\s\S]*\}/);
  if (match?.[0] === undefined) {
    return trimmed;
  }
  return match[0];
}
