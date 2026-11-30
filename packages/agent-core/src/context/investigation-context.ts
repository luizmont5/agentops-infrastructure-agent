import { randomUUID } from "node:crypto";

import type {
  AgentResult,
  ExecutionRecord,
  InvestigationContext,
  InvestigationStatus,
} from "../types/investigation.js";

export function createInvestigationContext(userRequest: string): InvestigationContext {
  return {
    id: randomUUID(),
    userRequest,
    startedAt: new Date().toISOString(),
    status: "running",
    findings: [],
    evidence: [],
    hypotheses: [],
    results: [],
    executionHistory: [],
  };
}

export function appendAgentResult(context: InvestigationContext, result: AgentResult): InvestigationContext {
  return {
    ...context,
    findings: [...context.findings, ...result.findings],
    evidence: [...context.evidence, ...result.evidence],
    hypotheses: [...context.hypotheses, ...result.uncertainties],
    results: [...context.results, result],
    executionHistory: [
      ...context.executionHistory,
      { agentId: result.agentId, status: result.status, summary: result.summary },
    ],
  };
}

export function appendRejection(context: InvestigationContext, agentId: string, summary: string): InvestigationContext {
  const record: ExecutionRecord = { agentId, status: "rejected", summary };
  return {
    ...context,
    executionHistory: [...context.executionHistory, record],
  };
}

export function finishContext(
  context: InvestigationContext,
  status: Exclude<InvestigationStatus, "running">,
  stopReason: string,
): InvestigationContext {
  return {
    ...context,
    status,
    stopReason,
  };
}

export function executedAgentIds(context: InvestigationContext): string[] {
  return context.executionHistory.filter((record) => record.status !== "rejected").map((record) => record.agentId);
}

export function executionCount(context: InvestigationContext, agentId: string): number {
  return executedAgentIds(context).filter((id) => id === agentId).length;
}
