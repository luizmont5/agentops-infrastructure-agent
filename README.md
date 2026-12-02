# AgentOps Infrastructure Agent

AgentOps investiga um incidente de infraestrutura descrito em texto. Um orquestrador escolhe agentes especializados, esses agentes consultam ferramentas somente leitura e o diagnóstico final sai da evidência coletada.

O problema é separar fato observado de hipótese. Um modelo sozinho pode sugerir perda de pacotes, equipamento offline ou congestionamento sem ter medido nada. Aqui a evidência verificada vem da execução das ferramentas. Texto do modelo não vira evidência. Sem evidência com status `ok`, a investigação termina `inconclusive`.

Nesta etapa o alvo é um simulador determinístico, acessado por um servidor MCP. A interface em `apps/web` conversa com a API. Não há dispositivos reais, SNMP, SSH nem remediação automática.

## O que o MVP faz

- Recebe a descrição do incidente em `POST /chat`.
- Escolhe `network-agent`, `infrastructure-agent` ou os dois, com um motivo registrado.
- Executa ferramentas MCP de leitura sobre um snapshot simulado.
- Devolve um relatório com evidência canônica, inferências, lacunas e recomendações.
- Inclui um rastro da investigação na própria resposta e linhas JSON no stderr.

## Arquitetura

```mermaid
flowchart TD
  chat["POST /chat"] --> orch[AgentOrchestrator]
  orch --> planner[InvestigationPlanner]
  planner --> agents["NetworkAgent ou InfrastructureAgent"]
  agents --> tools[PermittedToolExecutor]
  tools --> mcp[StdioMcpClient]
  mcp --> server[MCP Server]
  server --> repo["mock ou simulator"]
  agents --> gemini[GeminiProvider]
  orch --> diagnostic[DiagnosticAgent]
  diagnostic --> report["Relatorio e trace"]
```

O pacote `@agentops/ai-provider` é o único que importa `@google/genai`. O cliente MCP fica na API. O servidor MCP é o app `@agentops/mcp-server`. O simulador não é um app separado: os cenários ficam em `apps/mcp-server/src/infrastructure/simulator`.

| Agente | Ferramentas |
| --- | --- |
| `network-agent` | `ping_host`, `get_interface_metrics`, `get_network_topology`, `run_diagnostic` |
| `infrastructure-agent` | `get_device_status`, `get_device_logs`, `get_active_alerts`, `run_diagnostic` |
| `diagnostic-agent` | nenhuma |

O fluxo completo, os limites e o formato do relatório estão em [docs/architecture.md](docs/architecture.md).

## Stack

- Node.js 22 e pnpm 10
- TypeScript estrito
- pnpm workspaces: `apps/api`, `apps/mcp-server`, `apps/web`, `packages/agent-core`, `packages/ai-provider`
- Fastify
- React e Vite na interface
- Google Gemini, atrás do contrato `AIProvider`
- Model Context Protocol em stdio
- Zod nos argumentos das ferramentas
- Vitest

## Configuração

Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey) e copie o exemplo de ambiente.

```powershell
Copy-Item .env.example .env
```

```text
GEMINI_API_KEY=sua-chave
GEMINI_MODEL=gemini-3.8-flash
PORT=3000
INFRA_SOURCE=mock
INFRA_SCENARIO=healthy-network
```

`INFRA_SOURCE=mock` mantém o snapshot fixo anterior e ignora o cenário. `INFRA_SOURCE=simulator` carrega um cenário determinístico. Os ids são `healthy-network`, `intermittent-connectivity`, `device-offline`, `network-congestion`, `dns-failure` e `multiple-incidents`. Sem cenário, o simulador usa `healthy-network`. Um id desconhecido encerra o MCP antes do transporte. Trocar o cenário exige reiniciar a API.

O modelo padrão é `gemini-3.8-flash`, com `thinkingLevel` `LOW`. A chamada não envia `temperature`, `topP`, `topK` nem `candidateCount`. Quando o modelo pede uma ferramenta, a assinatura de raciocínio volta na mensagem seguinte. HTTP 429 é tratado como indisponibilidade, sem nova tentativa.

O arquivo `.env` fica de fora do Git. No nível gratuito, a Google pode usar os dados enviados para melhorar os produtos. Não envie dados reais de redes ou de clientes. Detalhes em [docs/security.md](docs/security.md).

## Como rodar

Na raiz do monorepo:

```bash
pnpm install
pnpm dev
```

`pnpm dev` compila os pacotes e o servidor MCP e sobe a API em `http://127.0.0.1:3000`. O processo do MCP sobe junto, em stdio, e termina quando a API fecha. O stderr do MCP mostra `infraSource` e `infraScenario`.

A interface sobe em outro processo, com a API já no ar:

```bash
pnpm dev:web
```

Abra o endereço que o Vite imprimir, em geral `http://localhost:5173`. O detalhe de cada tela está em [Interface](#interface).

Para uma execução a partir do build:

```bash
pnpm build
pnpm --filter @agentops/api start
```

Outros scripts estão em [docs/development.md](docs/development.md).

## Interface

`apps/web` consulta apenas `GET /health`, `GET /ready` e `POST /chat`. O proxy do Vite remove o prefixo `/api` e encaminha para `http://127.0.0.1:3000`, então a API continua sem CORS e o contrato de `/chat` não muda. A chave do Gemini permanece no backend.

| Rota | O que aparece |
| --- | --- |
| `/` | Saúde da API e do MCP, provedor só depois de um chat desta aba, simulador como não exposto e contagens da sessão |
| `/investigations` | Descrição do incidente, um único `POST /chat` e o relatório com evidência e rastro |
| `/agents` | Fluxo implementado no backend e a sequência real do `trace` selecionado |
| `/infrastructure` | Mapa só quando a evidência da sessão traz `get_network_topology` com `devices` e `links` |
| `/tools` | Ferramentas que apareceram no rastro ou na evidência, com o último status |
| `/settings` | URL base da API e tema, guardados no navegador |

O envio espera a resposta completa. O cliente corta a espera em 4 minutos, mostra o tempo decorrido e não repete o POST. Não há etapas inventadas de agente enquanto o pedido está em andamento. Saúde é consultada a cada 15 segundos.

O histórico fica em `sessionStorage` e some ao fechar a aba. Tema e URL ficam em `localStorage`. A URL padrão é `/api`. Apontar outra origem passa a depender de CORS no ambiente.

A tela não conta dispositivos ao vivo, não troca o cenário e não publica schema de ferramenta.

```bash
pnpm typecheck
pnpm test
```

## Exemplo de investigação

Com o simulador no cenário `multiple-incidents`, o pedido abaixo pede que os agentes percorram a rede e os dispositivos:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/chat -Method Post -ContentType "application/json" -Body '{"message":"Investigate the current infrastructure and identify all relevant issues."}'
```

O roteiro completo da demonstração está em [docs/demo.md](docs/demo.md).

A resposta traz `answer`, `selectedAgent`, `provider`, `model`, `executedAgents`, `status`, `stopReason`, `report` e `trace`. O bloco `evidence` do relatório é a evidência devolvida pelas ferramentas, não um resumo reescrito pelo modelo. Os números abaixo são os do cenário `multiple-incidents`; o texto de `diagnosis` varia com o modelo e precisa permanecer compatível com essa evidência.

```json
{
  "status": "completed",
  "stopReason": "As consultas planejadas foram executadas.",
  "executedAgents": ["network-agent", "infrastructure-agent", "diagnostic-agent"],
  "report": {
    "incident": "Investigate the current infrastructure and identify all relevant issues.",
    "summary": "ap-02 está offline, switch-02 Gi1/0/1 perde pacotes e server-01 eth0 está congestionado.",
    "issues": [
      {
        "description": "Consulta de rede registrada.",
        "confidence": 0.7,
        "agentId": "network-agent",
        "kind": "inference"
      }
    ],
    "evidence": [
      {
        "toolName": "ping_host",
        "status": "ok",
        "result": { "device_id": "ap-02", "reachable": false, "rtt_ms": null }
      },
      {
        "toolName": "get_interface_metrics",
        "status": "ok",
        "arguments": { "device_id": "switch-02", "interface_name": "Gi1/0/1" },
        "result": { "packet_loss_percent": 12, "errors": 40, "discards": 18 }
      },
      {
        "toolName": "get_interface_metrics",
        "status": "ok",
        "arguments": { "device_id": "server-01", "interface_name": "eth0" },
        "result": { "utilization": 96 }
      }
    ],
    "possibleCauses": [],
    "contradictions": [],
    "missingEvidence": ["O simulador não registra a causa física da indisponibilidade."],
    "recommendations": ["Verificar a utilização de server-01 eth0 antes de ampliar a capacidade."]
  },
  "trace": {
    "decisions": [
      { "action": "execute", "agentId": "network-agent", "reason": "A solicitação pede evidência de rede." }
    ],
    "tools": [
      { "toolName": "ping_host", "status": "ok", "elapsedMs": 4 }
    ],
    "limitsHit": [],
    "errors": []
  }
}
```

Nesse cenário o simulador também registra CPU 91 e memória 88 em `server-01`, o alerta `alert-ap-02-offline`, o alerta `alert-switch-02-loss` e o alerta `alert-server-01-congestion`. O relatório só deve citar o que estiver em `evidence`.

| Situação | HTTP |
| --- | --- |
| Mensagem ausente, vazia ou acima de 10.000 caracteres | 400 |
| Tempo de uma chamada esgotado antes de qualquer agente | 504 |
| Gemini indisponível, sem chave ou com HTTP 429 antes de qualquer agente | 503 |
| Resposta inválida do modelo antes de qualquer agente | 502 |
| Falha do provedor ou limite depois que algum agente já rodou | 200, com `status: inconclusive` |

`GET /health` responde 200 e informa se o MCP está `up` ou `down`. `GET /ready` responde 503 enquanto o cliente não está conectado, inclusive se o processo filho cair depois da subida.

Os limites são 5 agentes, 6 iterações, 16 chamadas ao modelo, 90 segundos por chamada e 4 execuções de ferramenta por agente.

## Testes

`pnpm test` cobre o ciclo dos agentes, o cliente MCP, a evidência das ferramentas, a API HTTP, os cinco cenários do simulador com um provedor falso e o cliente HTTP da interface. Esses cenários não dependem de cota do Gemini. O typecheck da interface é separado: `pnpm --filter @agentops/web typecheck`.

```bash
pnpm exec vitest run apps/api/src/investigation.scenarios.test.ts
```

Se `GEMINI_API_KEY` estiver definida, o teste ao vivo faz uma chamada curta e um `POST /chat`. Sem a chave, esse teste é ignorado.

## Limitações

- A infraestrutura é simulada. Os seis dispositivos são `router-01`, `switch-01`, `switch-02`, `ap-01`, `ap-02` e `server-01`.
- O cenário é escolhido na subida do processo e não muda sem reiniciar a API.
- A interface não persiste investigações, não troca o cenário e não consulta o inventário ao vivo.
- Não há autenticação, persistência no servidor, rede real nem ação corretiva.
- O diagnóstico pode ficar `inconclusive` quando a evidência não sustenta uma conclusão. Isso é o comportamento esperado.
- A cota do Gemini é finita. Uma resposta 429 não gera relatório.

## Roadmap

Fora deste MVP: persistência das investigações, autenticação, troca de cenário sem restart, endpoints de inventário e de ferramentas, nova tentativa com espera para HTTP 429, consulta a equipamentos reais e execução distribuída dos agentes.
