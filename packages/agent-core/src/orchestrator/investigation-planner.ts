import type { AIProvider } from "@agentops/ai-provider";

import { renderInvestigationPrompt, parseJsonObject } from "../agents/base-agent.js";
import type { BaseAgent } from "../agents/base-agent.js";
import type { InvestigationContext, PlannerDecision } from "../types/investigation.js";

export interface PlanOutcome {
  ok: true;
  decision: PlannerDecision;
}

export interface InvalidPlan {
  ok: false;
  reason: string;
}

export class InvestigationPlanner {
  async decide(
    context: InvestigationContext,
    investigators: readonly BaseAgent[],
    provider: AIProvider,
  ): Promise<PlanOutcome | InvalidPlan> {
    const catalog = investigators
      .map((agent) => `- id: ${agent.id}\n  name: ${agent.name}\n  description: ${agent.description}`)
      .join("\n");
    const result = await provider.generate({
      systemInstruction: [
        "You are the Investigation planner.",
        "Choose the next registered investigator or finish the investigation.",
        "Use the original request, agent capabilities, results already collected, and information gaps.",
        "Return JSON only. Do not select the diagnostic agent.",
      ].join("\n"),
      prompt: ["Available investigators:", catalog, "", renderInvestigationPrompt(context)].join("\n"),
      responseFormat: "json",
      jsonSchema: {
        type: "object",
        additionalProperties: false,
        required: ["action", "reason"],
        properties: {
          action: { type: "string", enum: ["execute", "finish"] },
          agentId: { type: "string" },
          reason: { type: "string" },
          objective: { type: "string" },
        },
      },
    });
    return parseDecision(result.text);
  }
}

function parseDecision(text: string): PlanOutcome | InvalidPlan {
  const parsed = parseJsonObject(text);
  if (parsed === undefined) {
    return { ok: false, reason: "O planner devolveu uma decisão que não é JSON válido." };
  }
  const reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
  if (reason === "") {
    return { ok: false, reason: "O planner não justificou a decisão." };
  }
  if (parsed.action === "finish") {
    return { ok: true, decision: { action: "finish", reason } };
  }
  if (parsed.action !== "execute" || typeof parsed.agentId !== "string" || parsed.agentId.trim() === "") {
    return { ok: false, reason: "O planner pediu uma execução sem agente válido." };
  }
  const decision: PlannerDecision = {
    action: "execute",
    agentId: parsed.agentId.trim(),
    reason,
  };
  if (typeof parsed.objective === "string" && parsed.objective.trim() !== "") {
    decision.objective = parsed.objective.trim();
  }
  return { ok: true, decision };
}
