import { useMemo } from "react";

import { StatusBadge } from "../components/ReportView.js";
import { formatDuration, formatWhen, shortId } from "../format.js";
import { successes } from "../evidence.js";
import { useHealth, useSession } from "../state/app-state.js";

export function OverviewPage() {
  const health = useHealth();
  const session = useSession();
  const done = successes(session.records);
  const provider = providerState(session.records);
  const statusCounts = useMemo(() => countBy(done.map((item) => item.result.status)), [done]);
  const failures = session.records.filter((item) => item.kind === "error").length;
  const tools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const record of done) {
      for (const tool of record.result.trace.tools) {
        counts.set(tool.toolName, (counts.get(tool.toolName) ?? 0) + 1);
      }
    }
    return [...counts.entries()];
  }, [done]);

  return (
    <>
      <p className="page-intro">Agentes investigam incidentes, executam ferramentas MCP e devolvem um relatório apoiado na evidência coletada.</p>
      <p className="notice">O histórico abaixo existe só nesta aba. A API não guarda investigações anteriores.</p>
      <section className="grid-4">
        <HealthCard label="API" value={health.api === "up" ? "Saudável" : "Indisponível"} detail={health.ready ? "Pronta para investigar" : "Readiness ausente"} tone={health.api === "up" ? "ok" : "danger"} />
        <HealthCard label="MCP" value={health.mcp === "up" ? "Conectado" : health.mcp === "down" ? "Desconectado" : "Desconhecido"} detail={health.api === "down" ? "A API não respondeu" : "Estado de /health"} tone={health.mcp === "up" ? "ok" : health.mcp === "down" ? "warn" : "danger"} />
        <HealthCard label="Provedor de IA" value={provider.value} detail={provider.detail} tone={provider.tone} />
        <HealthCard label="Simulador" value="Não exposto" detail="A API não informa fonte nem cenário" tone="neutral" />
      </section>
      <div className="split">
        <section className="panel">
          <h2>Investigações desta sessão</h2>
          {session.records.length === 0 ? (
            <p className="muted">Nenhuma investigação foi enviada nesta aba. Abra Investigações para descrever um incidente.</p>
          ) : (
            <div className="list">
              {session.records.map((record) => (
                <button key={record.id} type="button" aria-pressed={session.selectedId === record.id} onClick={() => session.select(record.id)}>
                  <strong>{shortId(record.kind === "result" ? record.result.report.investigationId : record.id)}</strong>
                  <div>{record.message}</div>
                  <div className="actions">
                    {record.kind === "result" ? <StatusBadge status={record.result.status} /> : <span className="badge danger">HTTP {record.status}</span>}
                    <span className="muted">{formatWhen(record.submittedAt)} · {formatDuration(record.durationMs)}</span>
                  </div>
                  <div className="muted">
                    {record.kind === "result" ? record.result.executedAgents.join(", ") || "sem agentes" : record.errorMessage}
                  </div>
                  <div>{record.kind === "result" ? record.result.report.summary : "A chamada não produziu relatório."}</div>
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="panel">
          <h2>Atividade da sessão</h2>
          {session.records.length === 0 ? <p className="muted">Os gráficos aparecem depois da primeira resposta real.</p> : (
            <>
              <Bars title="Resultados" rows={[...statusCounts.entries(), ...(failures > 0 ? [["falha de chamada", failures] as const] : [])]} />
              {tools.length === 0 ? <p className="muted">Nenhuma ferramenta foi executada nas investigações desta aba.</p> : <Bars title="Ferramentas executadas" rows={tools} />}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function HealthCard({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: "ok" | "warn" | "danger" | "neutral" }) {
  return (
    <article className="card">
      <span>{label}</span>
      <strong>{value}</strong>
      <small className={`badge ${tone}`}>{detail}</small>
    </article>
  );
}

function Bars({ title, rows }: { title: string; rows: Array<readonly [string, number]> }) {
  const max = Math.max(1, ...rows.map((row) => row[1]));
  const height = 28 + rows.length * 36;
  return (
    <svg className="chart" viewBox={`0 0 360 ${height}`} role="img" aria-label={title}>
      <title>{title}</title>
      {rows.map(([label, value], index) => {
        const width = (value / max) * 180;
        const y = 16 + index * 36;
        return (
          <g key={label}>
            <text x="0" y={y + 12}>{label}</text>
            <rect x="150" y={y} width={width} height="16" rx="4" fill="currentColor" opacity="0.75" />
            <text x={158 + width} y={y + 12}>{value}</text>
          </g>
        );
      })}
    </svg>
  );
}

function countBy(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function providerState(records: OverviewRecord[]): { value: string; detail: string; tone: "ok" | "warn" | "danger" | "neutral" } {
  const latest = records[0];
  if (latest === undefined) {
    return { value: "Não verificado", detail: "Nenhum POST /chat nesta sessão", tone: "neutral" };
  }
  if (latest.kind === "result") {
    return { value: "Respondeu", detail: `${latest.result.provider} · ${latest.result.model}`, tone: "ok" };
  }
  if (latest.status === 503) {
    return { value: "Indisponível", detail: latest.errorMessage, tone: "danger" };
  }
  return { value: "Última chamada falhou", detail: latest.errorMessage, tone: "warn" };
}

type OverviewRecord = ReturnType<typeof useSession>["records"][number];
