import type { AIProvider } from "@agentops/ai-provider";

import type { DiagnosticReport, Evidence, InvestigationContext } from "../types/investigation.js";
import { BaseAgent, parseJsonObject } from "./base-agent.js";

export class DiagnosticAgent extends BaseAgent {
  readonly id = "diagnostic-agent";
  readonly role = "diagnostic";
  readonly name = "Diagnostic Agent";
  readonly description = "Sintetiza o contexto da investigação em um relatório final, sem coletar evidências novas.";
  readonly instructions = [
    "You are the Diagnostic Agent.",
    "Synthesize only the investigation context you receive.",
    "Separate evidence from hypotheses. Do not invent evidence or start another investigation.",
    "State limitations when evidence is missing. Name contradictions when findings conflict.",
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
  required: ["diagnosis", "evidence", "hypotheses", "limitations", "recommendations", "contradictions"],
  properties: {
    diagnosis: { type: "string" },
    evidence: {
      type: "array",
      items: {
        type: "object",
        required: ["description", "sourceAgentId"],
        properties: {
          description: { type: "string" },
          sourceAgentId: { type: "string" },
        },
      },
    },
    hypotheses: { type: "array", items: { type: "string" } },
    limitations: { type: "array", items: { type: "string" } },
    recommendations: { type: "array", items: { type: "string" } },
    contradictions: { type: "array", items: { type: "string" } },
  },
};

export function fallbackReport(context: InvestigationContext): DiagnosticReport {
  const hypotheses = unique([...context.hypotheses, ...context.findings.map((finding) => finding.description)]);
  const limitations = ["O diagnóstico foi montado sem uma nova chamada ao modelo."];
  if (context.evidence.length === 0) {
    limitations.push("Nenhuma evidência foi coletada. Os achados permanecem hipóteses.");
  }
  return {
    diagnosis:
      context.findings.length === 0
        ? "A investigação não produziu achados suficientes para um diagnóstico."
        : context.findings.map((finding) => finding.description).join(" "),
    evidence: context.evidence,
    hypotheses,
    limitations: [...limitations, ...context.hypotheses],
    recommendations: ["Coletar evidências com ferramentas antes de confirmar qualquer hipótese."],
    contradictions: [],
  };
}

function renderDiagnosticContext(context: InvestigationContext): string {
  return JSON.stringify({
    userRequest: context.userRequest,
    findings: context.findings,
    evidence: context.evidence.map((item) => ({
      description: item.description,
      sourceAgentId: item.sourceAgentId,
      toolName: item.toolName ?? null,
      status: item.status ?? null,
      result: clip(item.result),
    })),
    hypotheses: context.hypotheses,
    results: context.results.map((result) => ({
      agentId: result.agentId,
      status: result.status,
      summary: result.summary,
    })),
    stopReason: context.stopReason ?? null,
  });
}

function clip(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  const serialized = JSON.stringify(value);
  if (serialized.length <= 500) {
    return value;
  }
  return `${serialized.slice(0, 500)}…`;
}

function parseReport(text: string): DiagnosticReport {
  const parsed = parseJsonObject(text);
  if (parsed === undefined) {
    return {
      diagnosis: "",
      evidence: [],
      hypotheses: [],
      limitations: [],
      recommendations: [],
      contradictions: [],
    };
  }
  return {
    diagnosis: readString(parsed.diagnosis),
    evidence: readEvidence(parsed.evidence),
    hypotheses: readStrings(parsed.hypotheses),
    limitations: readStrings(parsed.limitations),
    recommendations: readStrings(parsed.recommendations),
    contradictions: readStrings(parsed.contradictions),
  };
}

export function sanitizeReport(report: DiagnosticReport, context: InvestigationContext): DiagnosticReport {
  const known = new Set(context.evidence.map((item) => evidenceKey(item)));
  const evidence = report.evidence.filter((item) => known.has(evidenceKey(item)));
  const hypotheses = unique([...report.hypotheses, ...context.hypotheses, ...context.findings.map((item) => item.description)]);
  const limitations = [...report.limitations];
  if (context.evidence.length === 0) {
    limitations.push("Nenhuma evidência foi coletada. Os achados permanecem hipóteses.");
  }
  return {
    diagnosis: report.diagnosis || "A investigação não produziu um diagnóstico conclusivo.",
    evidence,
    hypotheses,
    limitations: unique(limitations),
    recommendations: report.recommendations,
    contradictions: report.contradictions,
  };
}

function evidenceKey(item: Evidence): string {
  return `${item.sourceAgentId}:${item.description.trim().toLowerCase()}`;
}

function readEvidence(value: unknown): Evidence[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const evidence: Evidence[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const description = "description" in item ? readString(item.description) : "";
    const sourceAgentId = "sourceAgentId" in item ? readString(item.sourceAgentId) : "";
    if (description === "" || sourceAgentId === "") {
      continue;
    }
    evidence.push({ description, sourceAgentId });
  }
  return evidence;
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
