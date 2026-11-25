import { AIProviderError, type AIProvider, type GenerateParams } from "@agentops/ai-provider";

import { DiagnosticAgent, fallbackReport } from "../agents/diagnostic-agent.js";
import { InfrastructureAgent } from "../agents/infrastructure-agent.js";
import { NetworkAgent } from "../agents/network-agent.js";
import {
  investigationLimits,
  type InvestigationLimits,
} from "../config/investigation-limits.js";
import {
  appendAgentResult,
  appendRejection,
  createInvestigationContext,
  executionCount,
  finishContext,
} from "../context/investigation-context.js";
import { AgentPool } from "../pool/agent-pool.js";
import { AgentRegistry } from "../registry/agent-registry.js";
import type { DiagnosticReport, InvestigationContext, InvestigationResult, InvestigationRunner, PlannerDecision } from "../types/investigation.js";
import { InvestigationPlanner } from "./investigation-planner.js";

export type OrchestratorErrorCode = "execution_failed";

export class OrchestratorError extends Error {
  readonly code: OrchestratorErrorCode;

  constructor(message: string, code: OrchestratorErrorCode, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OrchestratorError";
    this.code = code;
  }
}

export class BudgetExceeded extends Error {
  constructor() {
    super("Limite de chamadas ao modelo atingido.");
    this.name = "BudgetExceeded";
  }
}

export interface OrchestratorDependencies {
  pool: AgentPool;
  registry: AgentRegistry;
  provider: AIProvider;
  limits?: InvestigationLimits;
}

export class AgentOrchestrator implements InvestigationRunner {
  private readonly pool: AgentPool;
  private readonly registry: AgentRegistry;
  private readonly provider: AIProvider;
  private readonly limits: InvestigationLimits;
  private readonly planner = new InvestigationPlanner();

  constructor(dependencies: OrchestratorDependencies) {
    this.pool = dependencies.pool;
    this.registry = dependencies.registry;
    this.provider = dependencies.provider;
    this.limits = dependencies.limits ?? investigationLimits;
  }

  async run(message: string): Promise<InvestigationResult> {
    let context = createInvestigationContext(message);
    const budget = new BudgetedProvider(this.provider, this.limits);
    const executed: string[] = [];
    const investigators = this.pool.listAvailable().filter((agent) => agent.role === "investigator");
    if (investigators.length === 0) {
      throw new OrchestratorError("Nenhum agente investigador está disponível na pool.", "execution_failed");
    }

    try {
      for (let iteration = 0; iteration < this.limits.maxIterations; iteration += 1) {
        if (executed.length >= this.limits.maxAgents) {
          context = finishContext(context, "inconclusive", "Limite de agentes executados atingido.");
          break;
        }
        const outcome = await this.planner.decide(context, investigators, budget);
        if (!outcome.ok) {
          context = appendRejection(context, "planner", outcome.reason);
          continue;
        }
        if (outcome.decision.action === "finish") {
          context = finishContext(context, finishStatus(context), finishReason(context, outcome.decision.reason));
          break;
        }
        const agentId = outcome.decision.agentId ?? "unknown";
        const rejection = this.rejectionReason(outcome.decision, context);
        if (rejection !== undefined) {
          context = appendRejection(context, agentId, rejection);
          continue;
        }
        const agent = this.registry.get(agentId);
        if (agent === undefined) {
          context = appendRejection(context, agentId, `Agente selecionado não está disponível: ${agentId}`);
          continue;
        }
        const result = await agent.execute(context, budget);
        context = appendAgentResult(context, result);
        executed.push(agent.id);
      }
      if (context.status === "running") {
        context = finishContext(context, "inconclusive", "Limite de iterações atingido.");
      }
    } catch (error) {
      if (error instanceof BudgetExceeded || (error instanceof AIProviderError && executed.length > 0)) {
        context = finishContext(context, "inconclusive", error.message);
        return this.conclude(context, budget, executed, error instanceof AIProviderError);
      }
      throw error;
    }

    return this.conclude(context, budget, executed, false);
  }

  private rejectionReason(decision: PlannerDecision, context: InvestigationContext): string | undefined {
    const agentId = decision.agentId;
    if (agentId === undefined || agentId.trim() === "") {
      return "Decisão de execução sem agente.";
    }
    const agent = this.registry.get(agentId);
    if (agent === undefined || agent.role !== "investigator") {
      return `Agente selecionado não está disponível: ${agentId}`;
    }
    const runs = executionCount(context, agentId);
    if (runs === 0) {
      return undefined;
    }
    if (runs >= 2) {
      return `O agente ${agentId} já foi repetido.`;
    }
    const previous = context.results.at(-1);
    const suggested = previous?.suggestedNextAgents.includes(agentId) ?? false;
    if (decision.reason.trim() !== "" && suggested) {
      return undefined;
    }
    return `Seleção repetida de ${agentId} sem justificativa.`;
  }

  private async conclude(
    context: InvestigationContext,
    budget: BudgetedProvider,
    executed: string[],
    providerFailed: boolean,
  ): Promise<InvestigationResult> {
    const diagnostic = this.registry.get("diagnostic-agent");
    let report: DiagnosticReport;
    let selectedAgent = executed.at(-1) ?? "diagnostic-agent";
    const executedAgents = [...executed];

    if (!providerFailed && diagnostic instanceof DiagnosticAgent) {
      try {
        report = await diagnostic.diagnose(context, budget);
        selectedAgent = diagnostic.id;
        executedAgents.push(diagnostic.id);
      } catch (error) {
        if (!(error instanceof AIProviderError) && !(error instanceof BudgetExceeded)) {
          throw error;
        }
        report = fallbackReport(context);
      }
    } else {
      report = fallbackReport(context);
    }

    return {
      answer: report.diagnosis,
      selectedAgent,
      provider: budget.id,
      model: budget.model,
      report,
      executedAgents,
      status: context.status === "running" ? "inconclusive" : context.status,
      stopReason: context.stopReason ?? "Investigação encerrada.",
    };
  }
}

export function createDefaultOrchestrator(
  provider: AIProvider,
  limits?: InvestigationLimits,
): AgentOrchestrator {
  const registry = new AgentRegistry();
  registry.register(new NetworkAgent());
  registry.register(new InfrastructureAgent());
  registry.register(new DiagnosticAgent());
  return new AgentOrchestrator({
    pool: new AgentPool(registry),
    registry,
    provider,
    ...(limits === undefined ? {} : { limits }),
  });
}

class BudgetedProvider implements AIProvider {
  readonly id: string;
  readonly model: string;
  private calls = 0;

  constructor(
    private readonly inner: AIProvider,
    private readonly limits: InvestigationLimits,
  ) {
    this.id = inner.id;
    this.model = inner.model;
  }

  async generate(params: GenerateParams) {
    if (this.calls >= this.limits.maxModelCalls) {
      throw new BudgetExceeded();
    }
    this.calls += 1;
    return this.inner.generate({
      ...params,
      timeoutMs: params.timeoutMs ?? this.limits.callTimeoutMs,
    });
  }
}

function finishStatus(context: InvestigationContext): "completed" | "inconclusive" {
  return context.evidence.length > 0 ? "completed" : "inconclusive";
}

function finishReason(context: InvestigationContext, reason: string): string {
  if (context.evidence.length > 0) {
    return reason;
  }
  return `${reason} Nenhuma evidência foi coletada.`;
}
