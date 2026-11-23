import type { BaseAgent } from "../agents/base-agent.js";
import type { AgentRegistry } from "../registry/agent-registry.js";

export class AgentPool {
  constructor(private readonly registry: AgentRegistry) {}

  listAvailable(): BaseAgent[] {
    return this.registry.list();
  }

  get(id: string): BaseAgent | undefined {
    return this.registry.get(id);
  }
}
