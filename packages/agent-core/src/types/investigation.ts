export type InvestigationStatus = "running" | "completed" | "inconclusive";

export type AgentResultStatus = "success" | "partial" | "failed";

export interface AgentFinding {
  description: string;
  confidence: number;
  agentId: string;
}

export interface Evidence {
  description: string;
  sourceAgentId: string;
  kind?: "tool";
  toolName?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  executedAt?: string;
  status?: "ok" | "error";
}

export interface AgentResult {
  agentId: string;
  status: AgentResultStatus;
  summary: string;
  findings: AgentFinding[];
  evidence: Evidence[];
  uncertainties: string[];
  suggestedNextAgents: string[];
}

export interface ExecutionRecord {
  agentId: string;
  status: AgentResultStatus | "rejected";
  summary: string;
}

export interface InvestigationContext {
  id: string;
  userRequest: string;
  startedAt: string;
  status: InvestigationStatus;
  findings: AgentFinding[];
  evidence: Evidence[];
  hypotheses: string[];
  results: AgentResult[];
  executionHistory: ExecutionRecord[];
  stopReason?: string;
}

export interface PlannerDecision {
  action: "execute" | "finish";
  agentId?: string;
  reason: string;
  objective?: string;
}

export interface DiagnosticReport {
  diagnosis: string;
  evidence: Evidence[];
  hypotheses: string[];
  limitations: string[];
  recommendations: string[];
  contradictions: string[];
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
}

export interface InvestigationRunner {
  run(message: string): Promise<InvestigationResult>;
}
