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
import { PermittedToolExecutor } from "../tools/permitted-tool-executor.js";
import type { ToolExecutor } from "../tools/tool-executor.js";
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
  tools?: ToolExecutor;
}

export class AgentOrchestrator implements InvestigationRunner {
  private readonly pool: AgentPool;
  private readonly registry: AgentRegistry;
  private readonly provider: AIProvider;
  private readonly limits: InvestigationLimits;
  private readonly tools: ToolExecutor | undefined;
  private readonly planner = new InvestigationPlanner();

  constructor(dependencies: OrchestratorDependencies) {
    this.pool = dependencies.pool;
    this.registry = dependencies.registry;
    this.provider = dependencies.provider;
    this.limits = dependencies.limits ?? investigationLimits;
    this.tools = dependencies.tools;
  }

  async run(message: string): Promise<InvestigationResult> {
    const started = Date.now();
    let outcome = "error";
    try {
      const result = await this.investigate(message);
      outcome = "ok";
      return result;
    } catch (error) {
      outcome = error instanceof AIProviderError ? error.code : "error";
      throw error;
    } finally {
      logOperation({
        component: "AgentOrchestrator",
        operation: "run",
        elapsedMs: Date.now() - started,
        outcome,
      });
    }
  }

  private async investigate(message: string): Promise<InvestigationResult> {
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
        const permitted =
          this.tools === undefined || agent.allowedTools.length === 0
            ? undefined
            : new PermittedToolExecutor(this.tools, agent.allowedTools, this.limits.maxToolCallsPerAgent);
        const result = await agent.execute(context, budget, permitted);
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
  tools?: ToolExecutor,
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
    ...(tools === undefined ? {} : { tools }),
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
    const call = this.calls;
    const started = Date.now();
    const operation = operationName(params);
    try {
      const result = await this.inner.generate({
        ...params,
        timeoutMs: params.timeoutMs ?? this.limits.callTimeoutMs,
      });
      logOperation({
        component: "BudgetedProvider",
        operation,
        call,
        elapsedMs: Date.now() - started,
        outcome: "ok",
      });
      return result;
    } catch (error) {
      logOperation({
        component: "BudgetedProvider",
        operation,
        call,
        elapsedMs: Date.now() - started,
        outcome: error instanceof AIProviderError ? error.code : "error",
      });
      throw error;
    }
  }
}

function operationName(params: GenerateParams): string {
  const instruction = params.systemInstruction ?? "";
  if (instruction.includes("Investigation planner")) {
    return "planner.decide";
  }
  if (instruction.includes("Network Agent")) {
    return params.tools === undefined ? "network-agent.execute" : "network-agent.tools";
  }
  if (instruction.includes("Infrastructure Agent")) {
    return params.tools === undefined ? "infrastructure-agent.execute" : "infrastructure-agent.tools";
  }
  if (instruction.includes("Diagnostic Agent")) {
    return "diagnostic.diagnose";
  }
  return "generate";
}

function logOperation(entry: {
  component: string;
  operation: string;
  elapsedMs: number;
  outcome: string;
  call?: number;
}): void {
  console.error(JSON.stringify(entry));
}

function hasVerifiedEvidence(context: InvestigationContext): boolean {
  return context.evidence.some((item) => item.status === "ok");
}

function finishStatus(context: InvestigationContext): "completed" | "inconclusive" {
  return hasVerifiedEvidence(context) ? "completed" : "inconclusive";
}

function finishReason(context: InvestigationContext, reason: string): string {
  if (hasVerifiedEvidence(context)) {
    return reason;
  }
  return `${reason} Nenhuma evidência foi coletada.`;
}
