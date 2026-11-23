# Arquitetura da fundação multiagente

A API Fastify valida a mensagem e entrega o texto ao `AgentOrchestrator`. O orquestrador cria o contexto da investigação (`requestId`, `message`, `startedAt`), consulta a pool e pede ao `AIProvider` um JSON com o `agentId` mais adequado.

O identificador devolvido é conferido no `AgentRegistry`. Se não existir, a execução para com erro controlado. Não há agente de fallback. Se existir, o agente escolhido recebe o mesmo provedor e responde só com o texto da solicitação.

```mermaid
flowchart TD
  client[Cliente] --> chat["POST /chat"]
  chat --> orch[AgentOrchestrator]
  orch --> pool[AgentPool]
  pool --> registry[AgentRegistry]
  orch --> provider[AIProvider]
  provider --> gemini[GeminiProvider]
  gemini --> api[Gemini API]
  orch --> selected[Agente escolhido]
  selected --> provider
  selected --> response["answer, selectedAgent, provider, model"]
```

## Agentes registrados

| Id | Responsabilidade |
| --- | --- |
| `network-agent` | Conectividade, DNS, gateway, latência e intermitência |
| `infrastructure-agent` | Servidores, dispositivos, capacidade, armazenamento e serviços |

Os dois explicam causas plausíveis como hipóteses. Nenhum deles alega ter medido perda de pacote, falha de DNS ou defeito em um equipamento, porque ainda não há ferramentas de coleta.

## Provedor

`GeminiProvider` fala com `gemini-3.8-flash` pela SDK `@google/genai`. Trocar o fornecedor no futuro significa implementar outro `AIProvider` e injetá-lo no orquestrador. Network Agent, Infrastructure Agent, registry, pool e orquestrador permanecem iguais.
