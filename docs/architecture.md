# Arquitetura da investigação multiagente

`POST /chat` valida a mensagem e entrega o texto ao `AgentOrchestrator`. O orquestrador abre um contexto em memória e conduz um ciclo sequencial:

1. O planner escolhe o próximo agente investigador ou encerra.
2. O registry confirma que o agente existe e pode ser executado.
3. O agente devolve um resultado estruturado.
4. Achados, evidências e incertezas entram no contexto compartilhado.
5. O ciclo repete até haver conclusão ou um limite ser atingido.
6. O Diagnostic Agent sintetiza somente esse contexto.

```mermaid
flowchart TD
  chat["POST /chat"] --> orch[AgentOrchestrator]
  orch --> planner[InvestigationPlanner]
  planner --> decision{execute ou finish}
  decision -->|execute| agent[Network ou Infrastructure]
  agent --> context[Contexto compartilhado]
  context --> planner
  decision -->|finish ou limite| diagnostic[DiagnosticAgent]
  diagnostic --> report[Relatorio final]
```

O planner não escolhe o Diagnostic Agent. Uma sugestão de agente inexistente é rejeitada e registrada. A repetição de um agente só é aceita uma vez, quando a decisão traz justificativa e o resultado anterior pediu esse agente.

## Contexto

O contexto guarda o id, a solicitação, o status, os achados, as evidências, as hipóteses e o histórico. Ele não é persistido. Uma hipótese não é copiada para evidência. Enquanto não houver ferramentas, os agentes investigadores deixam a evidência vazia.

## Agentes registrados

| Id | Papel | Responsabilidade |
| --- | --- | --- |
| `network-agent` | investigador | Conectividade, DNS, gateway, latência e intermitência |
| `infrastructure-agent` | investigador | Servidores, dispositivos, capacidade, armazenamento e serviços |
| `diagnostic-agent` | diagnóstico | Relatório final a partir do contexto, sem investigação nova |

## Limites e falhas

Cada investigação começa com 5 agentes, 6 iterações, 10 chamadas ao modelo, 30 segundos por chamada e 10.000 caracteres na mensagem. Esses valores ficam em `investigationLimits`.

Se o Gemini falha antes de qualquer agente, a API responde 503. Se a falha acontece depois, ou se o limite estoura, a API responde 200 com status `inconclusive` e um relatório. Quando o modelo não consegue produzir o diagnóstico, o relatório é montado só com o contexto.

## Provedor

`GeminiProvider` é o único módulo que importa `@google/genai`. O timeout de cada chamada usa `AbortSignal`. Trocar o fornecedor significa implementar outro `AIProvider`.
