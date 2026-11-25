import { AIProviderError, type AIProvider } from "@agentops/ai-provider";

import type { InvestigationContext } from "../types/investigation.js";
import type { AgentResult, AgentResultStatus, Evidence } from "../types/investigation.js";

export type AgentRole = "investigator" | "diagnostic";

export abstract class BaseAgent {
  abstract readonly id: string;
  abstract readonly role: AgentRole;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly instructions: string;

  async execute(context: InvestigationContext, provider: AIProvider): Promise<AgentResult> {
    try {
      const result = await provider.generate({
        systemInstruction: this.instructions,
        prompt: renderInvestigationPrompt(context),
        responseFormat: "json",
        jsonSchema: agentResultSchema,
      });
      return parseAgentResult(result.text, this.id);
    } catch (error) {
      if (isProviderFailure(error)) {
        throw error;
      }
      return failedResult(this.id, "O agente devolveu um resultado que não pôde ser interpretado.");
    }
  }
}

const agentResultSchema = {
  type: "object",
  additionalProperties: false,
  required: ["status", "summary", "findings", "evidence", "uncertainties", "suggestedNextAgents"],
  properties: {
    status: { type: "string", enum: ["success", "partial", "failed"] },
    summary: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["description", "confidence"],
        properties: {
          description: { type: "string" },
          confidence: { type: "number" },
        },
      },
    },
    evidence: {
      type: "array",
      items: {
        type: "object",
        required: ["description"],
        properties: { description: { type: "string" } },
      },
    },
    uncertainties: { type: "array", items: { type: "string" } },
    suggestedNextAgents: { type: "array", items: { type: "string" } },
  },
};

export function renderInvestigationPrompt(context: InvestigationContext): string {
  const findings = context.findings.map((finding) => `- ${finding.agentId}: ${finding.description}`).join("\n");
  const evidence = context.evidence.map((item) => `- ${item.sourceAgentId}: ${item.description}`).join("\n");
  const history = context.results
    .map((result) => `- ${result.agentId} (${result.status}): ${result.summary}`)
    .join("\n");
  return [
    `Investigation ID: ${context.id}`,
    `Started at: ${context.startedAt}`,
    "",
    "User request:",
    context.userRequest,
    "",
    "Findings so far:",
    findings === "" ? "(none)" : findings,
    "",
    "Evidence so far:",
    evidence === "" ? "(none)" : evidence,
    "",
    "Uncertainties so far:",
    context.hypotheses.length === 0 ? "(none)" : context.hypotheses.map((item) => `- ${item}`).join("\n"),
    "",
    "Execution history:",
    history === "" ? "(none)" : history,
  ].join("\n");
}

export function parseAgentResult(text: string, agentId: string): AgentResult {
  const parsed = parseJsonObject(text);
  if (parsed === undefined) {
    return failedResult(agentId, "O agente devolveu um resultado que não pôde ser interpretado.");
  }
  return {
    agentId,
    status: readStatus(parsed.status),
    summary: readString(parsed.summary) || "O agente não apresentou um resumo.",
    findings: readFindings(parsed.findings, agentId),
    evidence: readEvidence(parsed.evidence, agentId),
    uncertainties: readStrings(parsed.uncertainties),
    suggestedNextAgents: readStrings(parsed.suggestedNextAgents),
  };
}

export function failedResult(agentId: string, summary: string): AgentResult {
  return {
    agentId,
    status: "failed",
    summary,
    findings: [],
    evidence: [],
    uncertainties: [summary],
    suggestedNextAgents: [],
  };
}

function readFindings(value: unknown, agentId: string): AgentResult["findings"] {
  if (!Array.isArray(value)) {
    return [];
  }
  const findings = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || !("description" in item)) {
      continue;
    }
    const description = readString(item.description);
    const confidence = "confidence" in item && typeof item.confidence === "number" ? item.confidence : undefined;
    if (description === "" || confidence === undefined || confidence < 0 || confidence > 1) {
      continue;
    }
    findings.push({ description, confidence, agentId });
  }
  return findings;
}

function readEvidence(value: unknown, agentId: string): Evidence[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const evidence: Evidence[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || !("description" in item)) {
      continue;
    }
    const description = readString(item.description);
    if (description === "") {
      continue;
    }
    evidence.push({ description, sourceAgentId: agentId });
  }
  return evidence;
}

function readStatus(value: unknown): AgentResultStatus {
  if (value === "success" || value === "partial" || value === "failed") {
    return value;
  }
  return "partial";
}

function readStrings(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(readString).filter((item) => item !== "");
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseJsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(extractJson(text));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    return trimmed;
  }
  const match = trimmed.match(/\{[\s\S]*\}/);
  return match?.[0] ?? trimmed;
}

function isProviderFailure(error: unknown): boolean {
  return error instanceof AIProviderError;
}
