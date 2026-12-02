import type { InvestigationResult } from "../types/api.js";
import { formatDuration, pretty } from "../format.js";

export function ReportView({ result, durationMs }: { result: InvestigationResult; durationMs: number }) {
  const report = result.report;
  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Relatório</h2>
        <p className="muted">{report.incident}</p>
        <p>{report.summary || report.diagnosis}</p>
        <div className="actions">
          <StatusBadge status={result.status} />
          <span className="timer">{formatDuration(durationMs)} nesta requisição</span>
        </div>
        <h3>Diagnóstico</h3>
        <p>{report.diagnosis}</p>
        <h3>Inferências</h3>
        {report.issues.length === 0 ? <p className="muted">Nenhuma inferência registrada.</p> : (
          <ul>
            {report.issues.map((issue) => (
              <li key={`${issue.agentId}-${issue.description}`}>
                {issue.description} <span className="muted">({issue.agentId}, confiança {issue.confidence}, {issue.kind})</span>
              </li>
            ))}
          </ul>
        )}
        <StringList title="Causas possíveis" items={report.possibleCauses} empty="Nenhuma causa foi confirmada além da evidência." />
        <StringList title="Contradições" items={report.contradictions} empty="Nenhuma contradição registrada." />
        <StringList title="Evidência ausente" items={report.missingEvidence} empty="O relatório não apontou lacunas adicionais." />
        <StringList title="Recomendações" items={report.recommendations} empty="Sem recomendação." />
        <StringList title="Limitações" items={report.limitations} empty="Sem limitações adicionais." />
      </section>
      <section className="panel">
        <h2>Rastro</h2>
        <p className="muted">Agentes: {result.executedAgents.join(", ") || "nenhum"}</p>
        <p className="muted">Parada: {result.stopReason}</p>
        <div className="trace">
          {result.trace.decisions.map((decision, index) => (
            <article key={`decision-${index}`}>
              <span className="kicker">{decision.action}</span>
              <div>
                <strong>{decision.agentId ?? "planner"}</strong>
                <div className="muted">{decision.reason}</div>
              </div>
              <span className="timer">{formatDuration(decision.elapsedMs)}</span>
            </article>
          ))}
          {result.trace.tools.map((tool, index) => (
            <article key={`tool-${tool.toolName}-${index}`}>
              <span className="kicker">tool</span>
              <div>
                <strong>{tool.toolName}</strong>
                <div className="muted">{tool.agentId}</div>
              </div>
              <span className={`badge ${tool.status === "ok" ? "ok" : "danger"}`}>{tool.status}</span>
            </article>
          ))}
        </div>
        {result.trace.limitsHit.length > 0 ? <StringList title="Limites" items={result.trace.limitsHit} empty="" /> : null}
        {result.trace.errors.length > 0 ? <StringList title="Erros" items={result.trace.errors} empty="" /> : null}
      </section>
      <section className="panel" style={{ gridColumn: "1 / -1" }}>
        <h2>Evidência</h2>
        {report.evidence.length === 0 ? <p className="muted">Nenhuma ferramenta devolveu evidência.</p> : report.evidence.map((item, index) => (
          <details key={`${item.toolName ?? "item"}-${index}`}>
            <summary>
              {item.toolName ?? "item"} · {item.sourceAgentId} · <span className={item.status === "ok" ? "badge ok" : "badge danger"}>{item.status ?? "sem status"}</span>
            </summary>
            <p>{item.description}</p>
            <pre>{pretty({ arguments: item.arguments ?? null, result: item.result ?? null, durationMs: item.durationMs ?? null })}</pre>
          </details>
        ))}
      </section>
    </div>
  );
}

function StringList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <>
      <h3>{title}</h3>
      {items.length === 0 ? <p className="muted">{empty}</p> : <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>}
    </>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "completed" ? "ok" : status === "inconclusive" ? "warn" : "neutral";
  return <span className={`badge ${tone}`}>{status}</span>;
}
