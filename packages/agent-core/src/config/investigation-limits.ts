export interface InvestigationLimits {
  maxAgents: number;
  maxIterations: number;
  maxModelCalls: number;
  callTimeoutMs: number;
  maxMessageLength: number;
  maxToolCallsPerAgent: number;
  toolTimeoutMs: number;
}

export const investigationLimits: InvestigationLimits = {
  maxAgents: 5,
  maxIterations: 6,
  maxModelCalls: 16,
  callTimeoutMs: 90_000,
  maxMessageLength: 10_000,
  maxToolCallsPerAgent: 4,
  toolTimeoutMs: 10_000,
};
