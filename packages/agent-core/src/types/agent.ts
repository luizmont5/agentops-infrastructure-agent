export interface InvestigationContext {
  requestId: string;
  message: string;
  startedAt: string;
}

export interface AgentExecution {
  answer: string;
  agentId: string;
  provider: string;
  model: string;
}

export interface InvestigationResult {
  answer: string;
  selectedAgent: string;
  provider: string;
  model: string;
}

export interface InvestigationRunner {
  run(message: string): Promise<InvestigationResult>;
}
