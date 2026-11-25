export interface InvestigationLimits {
  maxAgents: number;
  maxIterations: number;
  maxModelCalls: number;
  callTimeoutMs: number;
  maxMessageLength: number;
}

export const investigationLimits: InvestigationLimits = {
  maxAgents: 5,
  maxIterations: 6,
  maxModelCalls: 10,
  callTimeoutMs: 30_000,
  maxMessageLength: 10_000,
};
