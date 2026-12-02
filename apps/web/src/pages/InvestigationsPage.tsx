import { useEffect, useState } from "react";

import { ApiError } from "../api/client.js";
import { ReportView, StatusBadge } from "../components/ReportView.js";
import { formatDuration, formatWhen, shortId } from "../format.js";
import { useSession, useSettings } from "../state/app-state.js";

const MAX_MESSAGE = 10_000;
const EXAMPLES = [
  "Investigue a conectividade intermitente da rede.",
  "Identifique por que um access point está offline.",
  "Investigue um congestionamento incomum da rede.",
  "Analise os alertas ativos da infraestrutura.",
];

export function InvestigationsPage() {
  const settings = useSettings();
  const session = useSession();
  const [message, setMessage] = useState(EXAMPLES[0] ?? "");
  const [pending, setPending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const selected = session.records.find((record) => record.id === session.selectedId);

  useEffect(() => {
    if (!pending) {
      return undefined;
    }
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), 250);
    return () => clearInterval(timer);
  }, [pending]);

  async function submit() {
    const text = message.trim();
    if (text === "") {
      setLocalError("Descreva o incidente antes de enviar.");
      return;
    }
    if (text.length > MAX_MESSAGE) {
      setLocalError(`A mensagem excede o limite de ${MAX_MESSAGE} caracteres.`);
      return;
    }
    setLocalError(undefined);
    setPending(true);
    setElapsed(0);
    const submittedAt = new Date().toISOString();
    const started = Date.now();
    try {
      const result = await settings.client.investigate(text);
      session.add({
        kind: "result",
        id: result.report.investigationId || crypto.randomUUID(),
        submittedAt,
        durationMs: Date.now() - started,
        message: text,
        result,
      });
    } catch (error) {
      const failure = error instanceof ApiError
        ? error
        : new ApiError(0, "unavailable", "A API está indisponível.");
      session.add({
        kind: "error",
        id: crypto.randomUUID(),
        submittedAt,
        durationMs: Date.now() - started,
        message: text,
        status: failure.status,
        code: failure.code,
        errorMessage: failure.message,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <p className="page-intro">O envio chama POST /chat e espera a resposta completa. A interface não inventa etapas enquanto o pedido está em andamento.</p>
      <section className="panel">
        <label className="field">
          Descrição do incidente
          <textarea value={message} maxLength={MAX_MESSAGE} onChange={(event) => setMessage(event.target.value)} disabled={pending} />
        </label>
        <div className="examples" aria-label="Exemplos">
          {EXAMPLES.map((example) => (
            <button key={example} className="text-button" type="button" disabled={pending} onClick={() => setMessage(example)}>
              {example}
            </button>
          ))}
        </div>
        <div className="actions">
          <button className="primary" type="button" disabled={pending} onClick={() => void submit()}>
            {pending ? "Investigando" : "Investigar"}
          </button>
          <span className="muted">{message.trim().length}/{MAX_MESSAGE}</span>
          {pending ? <span className="timer" aria-live="polite">Tempo decorrido {formatDuration(elapsed)}. A execução no servidor é síncrona.</span> : null}
        </div>
        {localError !== undefined ? <p className="alert" role="alert">{localError}</p> : null}
      </section>
      <div className="split">
        <div>
          {selected === undefined ? <p className="notice">Nenhum resultado nesta aba.</p> : selected.kind === "error" ? (
            <section className="panel">
              <h2>A chamada falhou</h2>
              <p className="alert" role="alert">{errorLabel(selected.code, selected.status)}: {selected.errorMessage}</p>
              <p className="muted">Pedido: {selected.message}</p>
              <p className="muted">{formatWhen(selected.submittedAt)} · {formatDuration(selected.durationMs)}</p>
            </section>
          ) : <ReportView result={selected.result} durationMs={selected.durationMs} />}
        </div>
        <aside className="panel">
          <h2>Nesta aba</h2>
          {session.records.length === 0 ? <p className="muted">Os resultados ficam só até fechar a aba.</p> : (
            <div className="list">
              {session.records.map((record) => (
                <button key={record.id} type="button" aria-pressed={record.id === session.selectedId} onClick={() => session.select(record.id)}>
                  <strong>{shortId(record.kind === "result" ? record.result.report.investigationId : record.id)}</strong>
                  <div>{record.message}</div>
                  {record.kind === "result" ? <StatusBadge status={record.result.status} /> : <span className="badge danger">{record.code}</span>}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function errorLabel(code: string, status: number): string {
  if (status === 0) {
    return "API indisponível";
  }
  if (code === "validation") {
    return "Pedido inválido";
  }
  if (code === "timeout" || code === "unavailable" || code === "configuration" || code === "rate_limit") {
    return "Provedor";
  }
  return "Resposta da API";
}
