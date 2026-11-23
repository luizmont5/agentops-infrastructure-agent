# AgentOps Infrastructure Agent

Fundação do sistema multiagente de infraestrutura. A API recebe uma solicitação, o orquestrador escolhe um agente registrado na pool e devolve a resposta. O modelo inicial é o Gemini, mas os agentes dependem só do contrato `AIProvider`.

Nesta etapa os agentes respondem com conhecimento técnico a partir do texto enviado. Eles não inspecionam dispositivos, não consultam ferramentas e não afirmam ter encontrado uma falha real. MCP, simulador e interface web ficam para as próximas etapas.

## Arquitetura

```
POST /chat
  → Agent Orchestrator
    → Agent Pool + Agent Registry
      → Network Agent | Infrastructure Agent
        → AIProvider
          → GeminiProvider → Gemini API
```

O pacote `@agentops/ai-provider` é o único que importa `@google/genai`.

## Requisitos

- Node.js 22 ou superior
- pnpm 10

## Configuração

Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey) e copie o exemplo de ambiente:

```bash
cp .env.example .env
```

```
GEMINI_API_KEY=sua-chave
GEMINI_MODEL=gemini-3.8-flash
PORT=3000
```

O arquivo `.env` fica de fora do Git. No nível gratuito, a Google pode usar os dados enviados para melhorar os produtos. Não envie dados reais de redes ou de clientes.

O modelo `gemini-3.8-flash` tem cota gratuita de requisições e tokens. Essa cota não é ilimitada e pode mudar. A chamada usa `thinkingLevel` `LOW` e não envia `temperature`, `topP`, `topK` nem `candidateCount`, porque o Gemini 3.8 Flash rejeita ou ignora esses parâmetros.

## Scripts

```bash
pnpm install
pnpm dev
pnpm build
pnpm typecheck
pnpm test
```

`pnpm dev` compila os pacotes e sobe a API em `http://127.0.0.1:3000`.

## API

`GET /health`

```json
{ "status": "ok" }
```

`POST /chat`

```json
{ "message": "Explain the most common causes of intermittent network connectivity." }
```

```json
{
  "answer": "Intermittent connectivity...",
  "selectedAgent": "network-agent",
  "provider": "gemini",
  "model": "gemini-3.8-flash"
}
```

| Situação | HTTP |
| --- | --- |
| Mensagem ausente ou vazia | 400 |
| Agente selecionado fora do registry, ou falha de execução | 502 |
| Provedor sem chave ou indisponível | 503 |

Uma pergunta de conectividade tende a selecionar `network-agent`. Uma pergunta sobre servidores, dispositivos e capacidade tende a selecionar `infrastructure-agent`.

## Testes

`pnpm test` cobre os quatro cenários sem chamar a API do Gemini: conectividade, servidores e dispositivos, mensagem vazia e provedor indisponível. Também verifica que um identificador ausente no registry é rejeitado antes da execução.

Se `GEMINI_API_KEY` estiver definida, o teste ao vivo faz uma chamada curta e um `POST /chat`. Sem a chave, esse teste é ignorado.

Mais detalhes do fluxo estão em [docs/architecture.md](docs/architecture.md).
