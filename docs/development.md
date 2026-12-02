# Desenvolvimento

## Ambiente

- Node.js 22 ou superior
- pnpm 10
- Chave do Gemini só para chamadas reais. A suíte padrão usa um provedor falso.

Na raiz do monorepo:

```bash
pnpm install
Copy-Item .env.example .env
```

Preencha `GEMINI_API_KEY` no `.env`. O arquivo não entra no Git.

## Scripts

| Comando | Efeito |
| --- | --- |
| `pnpm dev` | Compila os pacotes e o servidor MCP e sobe a API em `http://127.0.0.1:3000` |
| `pnpm build` | Compila API, agent-core, ai-provider e MCP |
| `pnpm --filter @agentops/api start` | Sobe a API a partir de `dist`, depois do build |
| `pnpm typecheck` | Compila e roda `tsc --noEmit` nos workspaces |
| `pnpm test` | Roda a suíte Vitest |

`pnpm dev` também sobe o processo filho do MCP em stdio. Encerrar a API encerra esse filho.

## O que observar no stderr

Cada investigação escreve linhas JSON. Os campos estáveis são `component`, `investigationId`, `operation`, `elapsedMs` e `outcome`.

- `planner.execute` e `planner.finish` trazem o motivo da decisão em `outcome` e o agente em `agentId`.
- `tool.execute` traz `toolName` e o status em `outcome`.
- `limit` aparece quando um limite de agentes ou de iterações é atingido.
- `stop` repete o motivo final.

Na subida do MCP, uma linha `operation: boot` mostra `infraSource` e `infraScenario`. Se a fonte for `mock`, o cenário é ignorado.

## Erros comuns

- **503 `configuration` ou `unavailable` antes de qualquer agente.** A chave está vazia, o Gemini recusou a chamada ou devolveu HTTP 429. Não há nova tentativa automática. Uma falha 429 não vira diagnóstico.
- **504 `timeout`.** A chamada ao modelo passou de 90 segundos antes de qualquer agente. Se a falha ocorre depois, a API responde 200 com `status: inconclusive`.
- **503 em `GET /ready`.** O processo MCP não conectou ou o filho já terminou. `GET /health` continua 200 com `mcp: down`.
- **MCP encerra na subida.** `INFRA_SOURCE` diferente de `mock` ou `simulator`, ou `INFRA_SCENARIO` desconhecido. Os ids válidos são `healthy-network`, `intermittent-connectivity`, `device-offline`, `network-congestion`, `dns-failure` e `multiple-incidents`.
- **A investigação não mostra o incidente esperado.** `INFRA_SOURCE=mock` ignora `INFRA_SCENARIO`. Com `simulator`, o cenário fica fixo até reiniciar a API.
- **Resposta `inconclusive`.** Não houve evidência com status `ok`, o modelo falhou no meio da investigação ou um limite foi atingido. O relatório não confirma um incidente nesse caso.

## Limites usados em desenvolvimento

5 agentes, 6 iterações, 16 chamadas ao modelo, 90 segundos por chamada, 4 ferramentas por agente, 10 segundos por ferramenta e 10.000 caracteres na mensagem. Os valores estão em `packages/agent-core/src/config/investigation-limits.ts`.

## Depuração de um cenário

Suba a API com `INFRA_SOURCE=simulator` e o cenário desejado. Confira a linha de boot no stderr. `GET /ready` deve responder `mcp: up`. O `POST /chat` devolve `trace` e `report`. Para repetir o fluxo sem cota do Gemini:

```bash
pnpm exec vitest run apps/api/src/investigation.scenarios.test.ts
```
