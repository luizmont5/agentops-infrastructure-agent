import { formatDuration } from "../format.js";
import { selectedResult } from "../evidence.js";
import { useSession } from "../state/app-state.js";

const FLOW = ["Pedido", "Planner", "Agentes especializados", "Ferramentas MCP", "Evidência", "Relatório"];

export function AgentsPage() {
  const session = useSession();
  const current = selectedResult(session.records, session.selectedId);

  return (
    <>
      <p className="page-intro">O desenho abaixo descreve o fluxo implementado no backend. Ele não indica que algum agente está em execução agora.</p>
      <section className="panel">
        <h2>Fluxo implementado</h2>
        <div className="flow" aria-label="Fluxo da investigação">
          {FLOW.map((step, index) => (
            <span key={step} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span className="flow-step">{step}</span>
              {index < FLOW.length - 1 ? <span className="flow-arrow" aria-hidden="true">→</span> : null}
            </span>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Sequência da investigação selecionada</h2>
        {current === undefined ? (
          <p className="muted">Ainda não há um rastro real nesta aba. Envie uma investigação para ver decisões, agentes e ferramentas devolvidos pela API.</p>
        ) : (
          <div className="trace">
            <p className="muted">Investigação {current.result.report.investigationId}</p>
            {current.result.trace.decisions.map((decision, index) => (
              <article key={`d-${index}`}>
                <span className="kicker">decisão</span>
                <div>
                  <strong>{decision.action}{decision.agentId === undefined ? "" : ` · ${decision.agentId}`}</strong>
                  <div>{decision.reason}</div>
                </div>
                <span className="timer">{formatDuration(decision.elapsedMs)}</span>
              </article>
            ))}
            {current.result.trace.agents.map((agent, index) => (
              <article key={`a-${agent.agentId}-${index}`}>
                <span className="kicker">agente</span>
                <div>
                  <strong>{agent.agentId}</strong>
                  <div className="muted">{agent.status} · {agent.summary}</div>
                </div>
                <span className="timer">{formatDuration(agent.elapsedMs)}</span>
              </article>
            ))}
            {current.result.trace.tools.map((tool, index) => (
              <article key={`t-${tool.toolName}-${index}`}>
                <span className="kicker">ferramenta</span>
                <div>
                  <strong>{tool.toolName}</strong>
                  <div className="muted">{tool.agentId}</div>
                </div>
                <span className={`badge ${tool.status === "ok" ? "ok" : "danger"}`}>{tool.status}</span>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
