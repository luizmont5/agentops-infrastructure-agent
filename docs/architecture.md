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

O contexto guarda o id, a solicitação, o status, os achados, as evidências, as hipóteses e o histórico. Ele não é persistido. Uma hipótese não é copiada para evidência.

Evidência verificada vem só da execução de ferramentas. O texto do modelo não entra no contexto como evidência. Cada item de ferramenta guarda o nome, os argumentos, o resultado original, o instante, o status e o agente. Falha de ferramenta também fica registrada. A investigação só termina como `completed` quando existe evidência com status `ok`.

A API sobe um único cliente MCP em stdio. `GET /health` responde 200 e informa se o cliente está `up` ou `down`. `GET /ready` responde 503 enquanto o cliente não conectou. O gancho `onClose` chama `close()` do cliente, que encerra o processo filho. Quando o modelo pede uma ferramenta, a assinatura de raciocínio devolvida pelo Gemini volta na mensagem seguinte; sem ela a continuação da ferramenta é rejeitada.

## Agentes registrados

| Id | Papel | Responsabilidade |
| --- | --- | --- |
| `network-agent` | investigador | Conectividade, DNS, gateway, latência e intermitência |
| `infrastructure-agent` | investigador | Servidores, dispositivos, capacidade, armazenamento e serviços |
| `diagnostic-agent` | diagnóstico | Relatório final a partir do contexto, sem investigação nova |

## Limites e falhas

Cada investigação começa com 5 agentes, 6 iterações, 16 chamadas ao modelo, 90 segundos por chamada e 10.000 caracteres na mensagem. Esses valores ficam em `investigationLimits`.

Se o tempo de uma chamada estoura antes de qualquer agente, a API responde 504. Se o Gemini está indisponível ou sem configuração antes de qualquer agente, a API responde 503. Se a falha acontece depois, ou se o limite estoura, a API responde 200 com status `inconclusive` e um relatório. Quando o modelo não consegue produzir o diagnóstico, o relatório é montado só com o contexto.

## Provedor

`GeminiProvider` é o único módulo que importa `@google/genai`. O timeout de cada chamada usa `AbortSignal`. Uma chamada abortada localmente vira HTTP 504. Indisponibilidade do provedor continua HTTP 503. Trocar o fornecedor significa implementar outro `AIProvider`.
