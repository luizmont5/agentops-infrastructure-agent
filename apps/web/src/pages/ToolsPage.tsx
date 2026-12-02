import { toolRows } from "../evidence.js";
import { formatDuration } from "../format.js";
import { useSession } from "../state/app-state.js";

export function ToolsPage() {
  const session = useSession();
  const rows = toolRows(session.records);

  return (
    <>
      <p className="page-intro">A lista mostra ferramentas que realmente apareceram no rastro ou na evidência desta aba. Não há schema publicado pela API e não há execução manual.</p>
      {rows.length === 0 ? (
        <section className="panel">
          <h2>Nenhuma execução registrada</h2>
          <p className="muted">Depois de uma investigação, o último status de cada ferramenta fica aqui.</p>
        </section>
      ) : (
        <section className="panel">
          <h2>Último status observado</h2>
          <div className="list">
            {rows.map((row) => (
              <article key={row.name} className="choice">
                <strong>{row.name}</strong>
                <div className="actions">
                  <span className={`badge ${row.status === "ok" ? "ok" : "danger"}`}>{row.status}</span>
                  <span className="muted">{row.agentId}</span>
                  <span className="timer">{formatDuration(row.elapsedMs)}</span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
