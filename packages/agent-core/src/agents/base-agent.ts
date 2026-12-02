import { AIProviderError, type AIProvider, type ConversationMessage } from "@agentops/ai-provider";

import { investigationLimits } from "../config/investigation-limits.js";
import type { ToolExecutionResult, ToolExecutor } from "../tools/tool-executor.js";
import type { InvestigationContext } from "../types/investigation.js";
import type { AgentResult, AgentResultStatus, Evidence } from "../types/investigation.js";

export type AgentRole = "investigator" | "diagnostic";

const EVIDENCE_PROMPT_LIMIT = 500;

export abstract class BaseAgent {
  abstract readonly id: string;
  abstract readonly role: AgentRole;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly instructions: string;
  readonly allowedTools: readonly string[] = [];

  async execute(
    context: InvestigationContext,
    provider: AIProvider,
    tools?: ToolExecutor,
  ): Promise<AgentResult> {
    try {
      const collected = await this.collectToolEvidence(context, provider, tools);
      const result = await provider.generate({
        systemInstruction: this.instructions,
        prompt: renderFinalPrompt(context, collected),
        responseFormat: "json",
        jsonSchema: agentResultSchema,
      });
      return { ...parseAgentResult(result.text, this.id), evidence: collected };
    } catch (error) {
      if (isProviderFailure(error)) {
        throw error;
      }
      return failedResult(this.id, "O agente devolveu um resultado que não pôde ser interpretado.");
    }
  }

  private async collectToolEvidence(
    context: InvestigationContext,
    provider: AIProvider,
    tools: ToolExecutor | undefined,
  ): Promise<Evidence[]> {
    if (tools === undefined || this.allowedTools.length === 0) {
      return [];
    }
    let definitions;
    try {
      definitions = (await tools.listTools()).filter((tool) => this.allowedTools.includes(tool.name));
    } catch (error) {
      const evidence = toToolEvidence(this.id, "list_tools", {}, failedExecution(error), 0);
      logTool(context.id, this.id, "list_tools", evidence.durationMs ?? 0, "error");
      return [evidence];
    }
    if (definitions.length === 0) {
      return [];
    }
    const collected: Evidence[] = [];
    const messages: ConversationMessage[] = [{ role: "user", text: renderInvestigationPrompt(context) }];
    const rounds = investigationLimits.maxToolCallsPerAgent;
    for (let step = 0; step < rounds; step += 1) {
      const turn = await provider.generate({
        systemInstruction: this.instructions,
        prompt: renderInvestigationPrompt(context),
        tools: definitions,
        messages,
      });
      const calls = turn.toolCalls ?? [];
      if (calls.length === 0) {
        break;
      }
      messages.push({
        role: "model",
        ...(turn.text === "" ? {} : { text: turn.text }),
        toolCalls: calls,
      });
      for (const call of calls) {
        const started = Date.now();
        let execution: ToolExecutionResult;
        try {
          execution = await tools.execute(call.name, call.arguments);
        } catch (error) {
          execution = failedExecution(error);
        }
        const elapsedMs = Date.now() - started;
        const evidence = toToolEvidence(this.id, call.name, call.arguments, execution, elapsedMs);
        collected.push(evidence);
        logTool(context.id, this.id, call.name, elapsedMs, execution.status);
        messages.push({
          role: "tool",
          toolName: call.name,
          ...(call.id === undefined ? {} : { toolCallId: call.id }),
          toolResult: execution,
        });
      }
    }
    return collected;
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
  const evidence = context.evidence.map((item) => `- ${describeEvidence(item)}`).join("\n");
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
    evidence: [],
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

function renderFinalPrompt(context: InvestigationContext, collected: Evidence[]): string {
  const lines = [
    renderInvestigationPrompt(context),
    "",
    "Tool evidence collected in this turn (already verified; do not invent more):",
    collected.length === 0 ? "(none)" : collected.map((item) => `- ${describeEvidence(item)}`).join("\n"),
    "",
    "Respond with the investigation JSON. Leave evidence as an empty array.",
  ];
  return lines.join("\n");
}

export function toToolEvidence(
  agentId: string,
  toolName: string,
  args: Record<string, unknown>,
  execution: ToolExecutionResult,
  durationMs = 0,
): Evidence {
  const serialized = JSON.stringify(execution.result);
  const clipped = serialized.length > 240 ? `${serialized.slice(0, 240)}…` : serialized;
  return {
    description: `${toolName} (${execution.status}): ${clipped}`,
    sourceAgentId: agentId,
    kind: "tool",
    toolName,
    arguments: args,
    result: execution.result,
    executedAt: new Date().toISOString(),
    durationMs,
    status: execution.status,
  };
}

function failedExecution(error: unknown): ToolExecutionResult {
  const message = error instanceof Error ? error.message : "Falha ao executar a ferramenta.";
  return { status: "error", result: { message }, errorMessage: message };
}

function logTool(investigationId: string, agentId: string, toolName: string, elapsedMs: number, outcome: string): void {
  console.error(
    JSON.stringify({
      component: "BaseAgent",
      investigationId,
      operation: "tool.execute",
      agentId,
      toolName,
      elapsedMs,
      outcome,
    }),
  );
}

export function describeEvidence(item: Evidence): string {
  const payload = item.result === undefined ? "" : JSON.stringify(item.result);
  const clipped = payload.length > EVIDENCE_PROMPT_LIMIT ? `${payload.slice(0, EVIDENCE_PROMPT_LIMIT)}…` : payload;
  const tool = item.toolName === undefined ? "" : ` [${item.toolName} ${item.status ?? "unknown"}] ${clipped}`;
  return `${item.sourceAgentId}: ${item.description}${tool}`;
}
