# AgentOps Infrastructure Agent

Investigação multiagente de infraestrutura. A API recebe uma solicitação, o orquestrador escolhe os agentes e o diagnóstico final sai só do que foi coletado. O modelo inicial é o Gemini. Os agentes dependem do contrato `AIProvider` e das ferramentas pelo contrato `ToolExecutor`, sem importar o SDK do MCP.

Nesta etapa os agentes investigadores consultam um servidor MCP somente leitura, com infraestrutura simulada e determinística. Evidência verificada vem da execução das ferramentas. Texto do modelo não vira evidência. Interface web e dispositivos reais ficam para as próximas etapas.

## Arquitetura

```
POST /chat
  → Agent Orchestrator
    → Investigation Planner
      → Network Agent | Infrastructure Agent
        → ToolExecutor
          → MCP Client (stdio)
            → MCP Server
              → ferramentas simuladas
        → AIProvider
          → GeminiProvider → Gemini API
    → Diagnostic Agent
```

O pacote `@agentops/ai-provider` é o único que importa `@google/genai`. O cliente MCP fica na API. O servidor MCP é o app `@agentops/mcp-server`.

Ferramentas por agente:

| Agente | Ferramentas |
| --- | --- |
| `network-agent` | `ping_host`, `get_interface_metrics`, `get_network_topology`, `run_diagnostic` |
| `infrastructure-agent` | `get_device_status`, `get_device_logs`, `get_active_alerts`, `run_diagnostic` |
| `diagnostic-agent` | nenhuma |

## Requisitos

- Node.js 22 ou superior
- pnpm 10

## Configuração

Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey) e copie o exemplo de ambiente:

```bash
cp .env.example .env
```

No Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

```
GEMINI_API_KEY=sua-chave
GEMINI_MODEL=gemini-3.8-flash
PORT=3000
INFRA_SOURCE=mock
INFRA_SCENARIO=healthy-network
```

`INFRA_SOURCE` escolhe a origem lida pelo servidor MCP. Sem a variável, ou com `mock`, permanece o snapshot fixo anterior. Com `simulator`, o processo carrega um cenário determinístico. `INFRA_SCENARIO` aceita `healthy-network`, `intermittent-connectivity`, `device-offline`, `network-congestion`, `dns-failure` e `multiple-incidents`. Se a fonte for o simulador e o cenário não vier definido, vale `healthy-network`. Um id desconhecido encerra o processo MCP antes do transporte stdio. A troca de cenário exige reiniciar a API, porque o filho MCP mantém o snapshot da subida. Os agentes continuam consultando só as ferramentas MCP.

O arquivo `.env` fica de fora do Git. No nível gratuito, a Google pode usar os dados enviados para melhorar os produtos. Não envie dados reais de redes ou de clientes.

O modelo `gemini-3.8-flash` tem cota de requisições e tokens. Essa cota não é ilimitada e pode mudar. A chamada usa `thinkingLevel` `LOW` e não envia `temperature`, `topP`, `topK` nem `candidateCount`, porque o Gemini 3.8 Flash rejeita ou ignora esses parâmetros. Quando o modelo pede uma ferramenta, a assinatura de raciocínio da resposta volta na mensagem seguinte.

## Como rodar

Na raiz do monorepo:

```bash
pnpm install
pnpm dev
```

`pnpm dev` compila os pacotes e o servidor MCP e sobe a API em `http://127.0.0.1:3000`. O processo do MCP sobe junto, em stdio, e termina quando a API fecha.

Para uma execução a partir do build:

```bash
pnpm build
pnpm --filter @agentops/api start
```

Outros scripts:

```bash
pnpm typecheck
pnpm test
pnpm -r --if-present test
pnpm -r --if-present typecheck
```

`pnpm test` roda a suíte inteira. `pnpm -r --if-present test` só executa os workspaces que declaram o script `test`.

## API

`GET /health`

```json
{ "status": "ok", "mcp": "up" }
```

`GET /ready` responde 200 com `{ "status": "ready", "mcp": "up" }` quando o cliente MCP conectou. Sem essa conexão, responde 503.

`POST /chat`

```json
{ "message": "Explain the most common causes of intermittent network connectivity." }
```

A resposta traz `answer`, `selectedAgent`, `provider`, `model`, `executedAgents`, `status`, `stopReason` e `report`. O relatório separa evidência de hipótese. Sem evidência com status `ok`, a investigação fica `inconclusive`.

| Situação | HTTP |
| --- | --- |
| Mensagem ausente, vazia ou acima de 10.000 caracteres | 400 |
| Tempo de uma chamada esgotado antes de qualquer agente | 504 |
| Gemini indisponível ou sem chave antes de qualquer agente | 503 |
| Resposta inválida do modelo antes de qualquer agente | 502 |

Uma investigação de conectividade executa `network-agent`. Uma investigação de servidor executa `infrastructure-agent`. Se o resultado pedir outro domínio, o ciclo chama o segundo agente. O `diagnostic-agent` só entra no fim e não cria evidência.

Os limites são 5 agentes, 6 iterações, 16 chamadas ao modelo, 90 segundos por chamada e 4 execuções de ferramenta por agente.

## Testes

`pnpm test` cobre o ciclo dos agentes, o cliente MCP (lista, execução, falha e encerramento do processo filho), a evidência das ferramentas e a API HTTP. Esses cenários usam um provedor falso, exceto o teste ao vivo.

Se `GEMINI_API_KEY` estiver definida, o teste ao vivo faz uma chamada curta e um `POST /chat`. Sem a chave, esse teste é ignorado.

Mais detalhes do fluxo estão em [docs/architecture.md](docs/architecture.md).
