import type { AIProvider } from "@agentops/ai-provider";

import type { DiagnosticReport, InvestigationContext } from "../types/investigation.js";
import { BaseAgent, parseJsonObject } from "./base-agent.js";

export class DiagnosticAgent extends BaseAgent {
  readonly id = "diagnostic-agent";
  readonly role = "diagnostic";
  readonly name = "Diagnostic Agent";
  readonly description = "Sintetiza o contexto da investigação em um relatório final, sem coletar evidências novas.";
  readonly instructions = [
    "You are the Diagnostic Agent.",
    "Synthesize only the investigation context you receive.",
    "Separate observed facts from inferred causes. Do not invent metrics, hosts, or log lines.",
    "Tool results are the only observed facts. Findings are inferences and must not be stated as measurements.",
    "Put unconfirmed causes in possibleCauses. Put gaps in missingEvidence. Name conflicts in contradictions.",
    "Recommendations must follow the available evidence. Do not recommend a specific repair when evidence is missing.",
    "Respond in the same language as the user.",
  ].join("\n");

  async diagnose(context: InvestigationContext, provider: AIProvider): Promise<DiagnosticReport> {
    const result = await provider.generate({
      systemInstruction: this.instructions,
      prompt: [
        "Produce the final diagnostic report from this context only.",
        "",
        renderDiagnosticContext(context),
      ].join("\n"),
      responseFormat: "json",
      jsonSchema: diagnosticSchema,
    });
    return sanitizeReport(parseReport(result.text), context);
  }
}

const diagnosticSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "diagnosis", "possibleCauses", "contradictions", "missingEvidence", "recommendations", "limitations"],
  properties: {
    summary: { type: "string" },
    diagnosis: { type: "string" },
    possibleCauses: { type: "array", items: { type: "string" } },
    contradictions: { type: "array", items: { type: "string" } },
    missingEvidence: { type: "array", items: { type: "string" } },
    recommendations: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
  },
};

export function fallbackReport(context: InvestigationContext): DiagnosticReport {
  const possibleCauses = unique(context.hypotheses);
  const limitations = ["O diagnóstico foi montado sem uma nova chamada ao modelo."];
  const missingEvidence = missingVerifiedEvidence(context);
  const diagnosis =
    context.findings.length === 0
      ? "A investigação não produziu achados suficientes para um diagnóstico."
      : "A investigação registrou inferências, sem uma síntese nova do modelo.";
  return {
    investigationId: context.id,
    incident: context.userRequest,
    status: context.status === "running" ? "inconclusive" : context.status,
    agentsExecuted: context.results.map((result) => result.agentId),
    summary: diagnosis,
    diagnosis,
    issues: toIssues(context),
    evidence: context.evidence,
    possibleCauses,
    hypotheses: possibleCauses,
    contradictions: [],
    missingEvidence,
    limitations: unique([...limitations, ...unverifiedLimitations(context), ...context.hypotheses]),
    recommendations: ["Coletar evidências com ferramentas antes de confirmar qualquer hipótese."],
  };
}

function renderDiagnosticContext(context: InvestigationContext): string {
  return JSON.stringify({
    userRequest: context.userRequest,
    findings: context.findings,
    evidence: context.evidence.map((item) => ({
      description: boundText(item.description, 400),
      sourceAgentId: item.sourceAgentId,
      toolName: item.toolName ?? null,
      status: item.status ?? null,
      arguments: item.arguments ?? null,
      result: boundValue(item.result, 0),
    })),
    uncertainties: context.hypotheses,
    results: context.results.map((result) => ({
      agentId: result.agentId,
      status: result.status,
      summary: boundText(result.summary, 400),
    })),
    stopReason: context.stopReason ?? null,
  });
}

function boundText(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}

function boundValue(value: unknown, depth: number): unknown {
  if (value === undefined) {
    return null;
  }
  if (depth > 4) {
    return null;
  }
  if (typeof value === "string") {
    return boundText(value, 240);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 8).map((item) => boundValue(item, depth + 1));
  }
  if (!isRecord(value)) {
    return null;
  }
  const bounded: Record<string, unknown> = {};
  for (const key of Object.keys(value).slice(0, 24)) {
    bounded[key] = boundValue(value[key], depth + 1);
  }
  return bounded;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ModelDiagnostic {
  summary: string;
  diagnosis: string;
  possibleCauses: string[];
  hypotheses: string[];
  limitations: string[];
  recommendations: string[];
  contradictions: string[];
  missingEvidence: string[];
}

function parseReport(text: string): ModelDiagnostic {
  const parsed = parseJsonObject(text);
  if (parsed === undefined) {
    return emptyModelDiagnostic();
  }
  return {
    summary: readString(parsed.summary),
    diagnosis: readString(parsed.diagnosis),
    possibleCauses: readStrings(parsed.possibleCauses),
    hypotheses: readStrings(parsed.hypotheses),
    limitations: readStrings(parsed.limitations),
    recommendations: readStrings(parsed.recommendations),
    contradictions: readStrings(parsed.contradictions),
    missingEvidence: readStrings(parsed.missingEvidence),
  };
}

function emptyModelDiagnostic(): ModelDiagnostic {
  return {
    summary: "",
    diagnosis: "",
    possibleCauses: [],
    hypotheses: [],
    limitations: [],
    recommendations: [],
    contradictions: [],
    missingEvidence: [],
  };
}

export function sanitizeReport(report: ModelDiagnostic, context: InvestigationContext): DiagnosticReport {
  const verified = hasVerifiedEvidence(context);
  const possibleCauses = unique([...report.possibleCauses, ...report.hypotheses, ...context.hypotheses]);
  const limitations = [...report.limitations, ...unverifiedLimitations(context)];
  const missingEvidence = [...report.missingEvidence, ...missingVerifiedEvidence(context)];
  const diagnosis = report.diagnosis || report.summary || "A investigação não produziu um diagnóstico conclusivo.";
  return {
    investigationId: context.id,
    incident: context.userRequest,
    status: context.status === "running" ? "inconclusive" : context.status,
    agentsExecuted: context.results.map((result) => result.agentId),
    summary: report.summary || diagnosis,
    diagnosis,
    issues: toIssues(context),
    evidence: context.evidence,
    possibleCauses,
    hypotheses: possibleCauses,
    contradictions: unique(report.contradictions),
    missingEvidence: unique(missingEvidence),
    limitations: unique(limitations),
    recommendations: verified
      ? report.recommendations
      : ["Coletar evidências com ferramentas antes de confirmar qualquer hipótese."],
  };
}

function toIssues(context: InvestigationContext): DiagnosticReport["issues"] {
  return context.findings.map((finding) => ({
    description: finding.description,
    confidence: finding.confidence,
    agentId: finding.agentId,
    kind: "inference" as const,
  }));
}

function hasVerifiedEvidence(context: InvestigationContext): boolean {
  return context.evidence.some((item) => item.status === "ok");
}

function unverifiedLimitations(context: InvestigationContext): string[] {
  if (hasVerifiedEvidence(context)) {
    return [];
  }
  if (context.evidence.length === 0) {
    return ["Nenhuma evidência foi coletada. Os achados permanecem hipóteses."];
  }
  return ["Nenhuma ferramenta devolveu evidência com status ok. Os achados permanecem hipóteses."];
}

function missingVerifiedEvidence(context: InvestigationContext): string[] {
  if (hasVerifiedEvidence(context)) {
    return [];
  }
  if (context.evidence.length === 0) {
    return ["Nenhuma ferramenta devolveu evidência verificada."];
  }
  return ["As ferramentas executadas não produziram evidência verificada."];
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

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value !== ""))];
}
