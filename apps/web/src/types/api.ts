export type InvestigationStatus = "running" | "completed" | "inconclusive";

export interface Evidence {
  description: string;
  sourceAgentId: string;
  kind?: "tool";
  toolName?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  executedAt?: string;
  durationMs?: number;
  status?: "ok" | "error";
}

export interface DiagnosticIssue {
  description: string;
  confidence: number;
  agentId: string;
  kind: "inference";
}

export interface DiagnosticReport {
  investigationId: string;
  incident: string;
  status: Exclude<InvestigationStatus, "running">;
  agentsExecuted: string[];
  summary: string;
  diagnosis: string;
  issues: DiagnosticIssue[];
  evidence: Evidence[];
  possibleCauses: string[];
  hypotheses: string[];
  contradictions: string[];
  missingEvidence: string[];
  limitations: string[];
  recommendations: string[];
}

export interface TraceDecision {
  action: "execute" | "finish" | "reject";
  reason: string;
  elapsedMs: number;
  agentId?: string;
}

export interface TraceAgent {
  agentId: string;
  status: string;
  summary: string;
  elapsedMs: number;
}

export interface TraceTool {
  agentId: string;
  toolName: string;
  status: "ok" | "error";
  elapsedMs: number;
}

export interface InvestigationTrace {
  investigationId: string;
  decisions: TraceDecision[];
  agents: TraceAgent[];
  tools: TraceTool[];
  limitsHit: string[];
  errors: string[];
  stopReason: string;
}

export interface InvestigationResult {
  answer: string;
  selectedAgent: string;
  provider: string;
  model: string;
  report: DiagnosticReport;
  executedAgents: string[];
  status: InvestigationStatus;
  stopReason: string;
  trace: InvestigationTrace;
}

export interface HealthResponse {
  status: "ok";
  mcp: "up" | "down";
}

export interface ReadyResponse {
  httpStatus: 200 | 503;
  status: "ready" | "not_ready";
  mcp: "up" | "down";
}

export interface ApiFailureBody {
  error?: string;
  message?: string;
}
