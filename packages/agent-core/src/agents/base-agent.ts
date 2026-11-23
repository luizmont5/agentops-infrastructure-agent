import type { AIProvider } from "@agentops/ai-provider";

import type { AgentExecution, InvestigationContext } from "../types/agent.js";

export abstract class BaseAgent {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly instructions: string;

  async execute(context: InvestigationContext, provider: AIProvider): Promise<AgentExecution> {
    const result = await provider.generate({
      systemInstruction: this.instructions,
      prompt: [
        `Request ID: ${context.requestId}`,
        `Started at: ${context.startedAt}`,
        "",
        context.message,
      ].join("\n"),
    });

    return {
      answer: result.text,
      agentId: this.id,
      provider: result.provider,
      model: result.model,
    };
  }
}
