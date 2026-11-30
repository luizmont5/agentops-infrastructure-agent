import type { ToolDefinition } from "@agentops/ai-provider";

export type { ToolDefinition };

export interface ToolExecutionResult {
  status: "ok" | "error";
  result: unknown;
  errorMessage?: string;
}

export interface ToolExecutor {
  listTools(): Promise<ToolDefinition[]>;
  execute(name: string, args: Record<string, unknown>): Promise<ToolExecutionResult>;
}
