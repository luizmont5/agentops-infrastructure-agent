import type { ToolDefinition } from "@agentops/ai-provider";
import type { ToolExecutionResult, ToolExecutor } from "@agentops/agent-core";

import type { StdioMcpClient } from "./stdio-mcp-client.js";

export class McpToolExecutor implements ToolExecutor {
  constructor(private readonly client: StdioMcpClient) {}

  listTools(): Promise<ToolDefinition[]> {
    return this.client.listTools();
  }

  async execute(name: string, args: Record<string, unknown>): Promise<ToolExecutionResult> {
    try {
      const response = await this.client.callTool(name, args);
      if (response.isError) {
        return {
          status: "error",
          result: response.result,
          errorMessage: "A ferramenta devolveu um erro.",
        };
      }
      return { status: "ok", result: response.result };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao executar a ferramenta.";
      return { status: "error", result: { message }, errorMessage: message };
    }
  }
}
