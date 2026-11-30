import type { ToolDefinition } from "@agentops/ai-provider";

import type { ToolExecutionResult, ToolExecutor } from "./tool-executor.js";

export class PermittedToolExecutor implements ToolExecutor {
  private calls = 0;

  constructor(
    private readonly inner: ToolExecutor,
    private readonly allowed: readonly string[],
    private readonly maxCalls: number,
  ) {}

  async listTools(): Promise<ToolDefinition[]> {
    const tools = await this.inner.listTools();
    const allowed = new Set(this.allowed);
    return tools.filter((tool) => allowed.has(tool.name));
  }

  async execute(name: string, args: Record<string, unknown>): Promise<ToolExecutionResult> {
    if (!this.allowed.includes(name)) {
      return {
        status: "error",
        result: { code: "tool_not_allowed", tool: name },
        errorMessage: `Ferramenta não autorizada para este agente: ${name}`,
      };
    }
    if (this.calls >= this.maxCalls) {
      return {
        status: "error",
        result: { code: "tool_call_limit", tool: name },
        errorMessage: `Limite de ${this.maxCalls} execuções de ferramenta atingido.`,
      };
    }
    this.calls += 1;
    return this.inner.execute(name, args);
  }
}
