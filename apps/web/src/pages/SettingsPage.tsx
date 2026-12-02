import { useState } from "react";

import { DEFAULT_API_BASE } from "../api/client.js";
import { useSettings } from "../state/app-state.js";

export function SettingsPage() {
  const settings = useSettings();
  const [draft, setDraft] = useState(settings.baseUrl);
  const [saved, setSaved] = useState(false);

  return (
    <>
      <p className="page-intro">A chave do Gemini permanece no backend. Este navegador só guarda a URL da API e o tema.</p>
      <section className="panel">
        <h2>Conexão</h2>
        <label className="field">
          URL base da API
          <input value={draft} onChange={(event) => { setDraft(event.target.value); setSaved(false); }} spellCheck={false} />
        </label>
        <p className="muted">O padrão {DEFAULT_API_BASE} usa o proxy do Vite para 127.0.0.1:3000. Outra origem precisa de CORS no ambiente.</p>
        <div className="actions">
          <button className="primary" type="button" onClick={() => { settings.setBaseUrl(draft); setSaved(true); }}>Salvar URL</button>
          {saved ? <span className="badge ok">URL salva neste navegador</span> : null}
        </div>
      </section>
      <section className="panel">
        <h2>Tema</h2>
        <div className="actions">
          <button className="text-button" type="button" aria-pressed={settings.theme === "dark"} onClick={() => settings.setTheme("dark")}>Escuro</button>
          <button className="text-button" type="button" aria-pressed={settings.theme === "light"} onClick={() => settings.setTheme("light")}>Claro</button>
        </div>
      </section>
      <section className="panel">
        <h2>Simulador</h2>
        <p className="muted">A fonte e o cenário vêm de INFRA_SOURCE e INFRA_SCENARIO na subida da API. Esta tela não troca o cenário e não mostra um valor que a API não devolve.</p>
      </section>
    </>
  );
}
