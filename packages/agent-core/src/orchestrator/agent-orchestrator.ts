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
import type {
  DiagnosticReport,
  InvestigationContext,
  InvestigationResult,
  InvestigationRunner,
  InvestigationTrace,
  PlannerDecision,
  TraceDecision,
} from "../types/investigation.js";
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
    let investigationId: string | undefined;
    try {
      const result = await this.investigate(message, (id) => {
        investigationId = id;
      });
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
        ...(investigationId === undefined ? {} : { investigationId }),
      });
    }
  }

  private async investigate(message: string, onId: (id: string) => void): Promise<InvestigationResult> {
    let context = createInvestigationContext(message);
    onId(context.id);
    const trace = emptyTrace(context.id);
    const budget = new BudgetedProvider(this.provider, this.limits, context.id);
    const executed: string[] = [];
    const investigators = this.pool.listAvailable().filter((agent) => agent.role === "investigator");
    if (investigators.length === 0) {
      throw new OrchestratorError("Nenhum agente investigador está disponível na pool.", "execution_failed");
    }

    try {
      for (let iteration = 0; iteration < this.limits.maxIterations; iteration += 1) {
        if (executed.length >= this.limits.maxAgents) {
          const reason = "Limite de agentes executados atingido.";
          trace.limitsHit.push(reason);
          logInvestigation(context.id, "limit", reason);
          context = finishContext(context, "inconclusive", reason);
          break;
        }
        const started = Date.now();
        const outcome = await this.planner.decide(context, investigators, budget);
        const elapsedMs = Date.now() - started;
        if (!outcome.ok) {
          recordDecision(trace, { action: "reject", reason: outcome.reason, elapsedMs, agentId: "planner" });
          logInvestigation(context.id, "planner.reject", outcome.reason, elapsedMs);
          context = appendRejection(context, "planner", outcome.reason);
          continue;
        }
        if (outcome.decision.action === "finish") {
          recordDecision(trace, { action: "finish", reason: outcome.decision.reason, elapsedMs });
          logInvestigation(context.id, "planner.finish", outcome.decision.reason, elapsedMs);
          context = finishContext(context, finishStatus(context), finishReason(context, outcome.decision.reason));
          break;
        }
        const agentId = outcome.decision.agentId ?? "unknown";
        recordDecision(trace, { action: "execute", agentId, reason: outcome.decision.reason, elapsedMs });
        logInvestigation(context.id, "planner.execute", outcome.decision.reason, elapsedMs, agentId);
        const rejection = this.rejectionReason(outcome.decision, context);
        if (rejection !== undefined) {
          recordDecision(trace, { action: "reject", agentId, reason: rejection, elapsedMs: 0 });
          logInvestigation(context.id, "agent.reject", rejection, 0, agentId);
          context = appendRejection(context, agentId, rejection);
          continue;
        }
        const agent = this.registry.get(agentId);
        if (agent === undefined) {
          const reason = `Agente selecionado não está disponível: ${agentId}`;
          recordDecision(trace, { action: "reject", agentId, reason, elapsedMs: 0 });
          logInvestigation(context.id, "agent.reject", reason, 0, agentId);
          context = appendRejection(context, agentId, reason);
          continue;
        }
        const permitted =
          this.tools === undefined || agent.allowedTools.length === 0
            ? undefined
            : new PermittedToolExecutor(this.tools, agent.allowedTools, this.limits.maxToolCallsPerAgent);
        const agentStarted = Date.now();
        const result = await agent.execute(context, budget, permitted);
        const agentElapsed = Date.now() - agentStarted;
        context = appendAgentResult(context, result);
        executed.push(agent.id);
        trace.agents.push({
          agentId: agent.id,
          status: result.status,
          summary: result.summary,
          elapsedMs: agentElapsed,
        });
        for (const item of result.evidence) {
          if (item.toolName === undefined) {
            continue;
          }
          trace.tools.push({
            agentId: agent.id,
            toolName: item.toolName,
            status: item.status === "ok" ? "ok" : "error",
            elapsedMs: item.durationMs ?? 0,
          });
        }
        logInvestigation(context.id, "agent.execute", result.summary, agentElapsed, agent.id);
      }
      if (context.status === "running") {
        const reason = "Limite de iterações atingido.";
        trace.limitsHit.push(reason);
        logInvestigation(context.id, "limit", reason);
        context = finishContext(context, "inconclusive", reason);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha na investigação.";
      trace.errors.push(message);
      if (error instanceof BudgetExceeded) {
        trace.limitsHit.push(message);
      }
      if (error instanceof BudgetExceeded || (error instanceof AIProviderError && executed.length > 0)) {
        context = finishContext(context, "inconclusive", message);
        return this.conclude(context, budget, executed, error instanceof AIProviderError, trace);
      }
      throw error;
    }

    return this.conclude(context, budget, executed, false, trace);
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
    trace: InvestigationTrace,
  ): Promise<InvestigationResult> {
    const diagnostic = this.registry.get("diagnostic-agent");
    let report: DiagnosticReport;
    let selectedAgent = executed.at(-1) ?? "diagnostic-agent";
    const executedAgents = [...executed];

    if (!providerFailed && diagnostic instanceof DiagnosticAgent) {
      try {
        const diagnosticStarted = Date.now();
        report = await diagnostic.diagnose(context, budget);
        trace.agents.push({
          agentId: diagnostic.id,
          status: "success",
          summary: report.summary,
          elapsedMs: Date.now() - diagnosticStarted,
        });
        selectedAgent = diagnostic.id;
        executedAgents.push(diagnostic.id);
      } catch (error) {
        if (!(error instanceof AIProviderError) && !(error instanceof BudgetExceeded)) {
          throw error;
        }
        report = fallbackReport(context);
        trace.errors.push(error instanceof Error ? error.message : "Falha ao gerar o diagnóstico.");
      }
    } else {
      report = fallbackReport(context);
    }

    const status = context.status === "running" ? "inconclusive" : context.status;
    const stopReason = context.stopReason ?? "Investigação encerrada.";
    report = { ...report, status, agentsExecuted: executedAgents };
    trace.stopReason = stopReason;
    logInvestigation(context.id, "stop", stopReason);
    return {
      answer: report.diagnosis,
      selectedAgent,
      provider: budget.id,
      model: budget.model,
      report,
      executedAgents,
      status,
      stopReason,
      trace,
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

function emptyTrace(investigationId: string): InvestigationTrace {
  return {
    investigationId,
    decisions: [],
    agents: [],
    tools: [],
    limitsHit: [],
    errors: [],
    stopReason: "",
  };
}

function recordDecision(trace: InvestigationTrace, decision: TraceDecision): void {
  trace.decisions.push(decision);
}

function logInvestigation(
  investigationId: string,
  operation: string,
  summary: string,
  elapsedMs = 0,
  agentId?: string,
): void {
  console.error(
    JSON.stringify({
      component: "AgentOrchestrator",
      investigationId,
      operation,
      elapsedMs,
      outcome: summary,
      ...(agentId === undefined ? {} : { agentId }),
    }),
  );
}

class BudgetedProvider implements AIProvider {
  readonly id: string;
  readonly model: string;
  private calls = 0;

  constructor(
    private readonly inner: AIProvider,
    private readonly limits: InvestigationLimits,
    private readonly investigationId: string,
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
        investigationId: this.investigationId,
        operation,
        call,
        elapsedMs: Date.now() - started,
        outcome: "ok",
      });
      return result;
    } catch (error) {
      logOperation({
        component: "BudgetedProvider",
        investigationId: this.investigationId,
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
  investigationId?: string;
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
  if (context.evidence.length === 0) {
    return `${reason} Nenhuma evidência foi coletada.`;
  }
  return `${reason} Nenhuma evidência verificada foi coletada.`;
}
