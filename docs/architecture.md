# Arquitetura da investigação multiagente

`POST /chat` valida a mensagem e entrega o texto ao `AgentOrchestrator`. O orquestrador abre um contexto em memória e conduz um ciclo sequencial:

1. O planner escolhe o próximo agente investigador ou encerra, sempre com um motivo.
2. O registry confirma que o agente existe e pode ser executado.
3. O agente consulta as ferramentas permitidas e devolve um resultado estruturado.
4. Achados, evidências e incertezas entram no contexto compartilhado.
5. O ciclo repete até haver conclusão ou um limite ser atingido.
6. O Diagnostic Agent sintetiza somente esse contexto.
7. A API devolve o relatório e o rastro da execução.

```mermaid
flowchart TD
  chat["POST /chat"] --> orch[AgentOrchestrator]
  orch --> planner[InvestigationPlanner]
  planner --> decision{execute ou finish}
  decision -->|execute| agent[Network ou Infrastructure]
  agent --> tools[Ferramentas MCP]
  tools --> context[Contexto compartilhado]
  context --> planner
  decision -->|finish ou limite| diagnostic[DiagnosticAgent]
  diagnostic --> report[Relatorio e trace]
```

O planner não escolhe o Diagnostic Agent. Uma sugestão de agente inexistente é rejeitada e registrada no rastro. A repetição de um agente só é aceita uma vez, quando a decisão traz justificativa e o resultado anterior pediu esse agente.

## Seleção dinâmica

O planner recebe o pedido original, o catálogo dos investigadores disponíveis e o que já foi coletado. A decisão é JSON com `action` `execute` ou `finish`, o `agentId` quando há execução, e `reason`. Essa justificativa entra em `trace.decisions` e no stderr, no campo `outcome` da operação `planner.execute` ou `planner.finish`.

O `network-agent` trata conectividade, DNS, gateway, latência e intermitência. O `infrastructure-agent` trata servidores, dispositivos, capacidade, armazenamento e serviços. Um resultado pode sugerir o outro agente. O diagnóstico não abre uma investigação nova.

## Contexto e evidência

O contexto guarda o id, a solicitação, o status, os achados, as evidências, as incertezas e o histórico. Ele não é persistido. Uma incerteza do agente vai para hipóteses. Um achado não é copiado para hipótese: no relatório ele aparece em `issues`, com `kind: inference`.

Evidência verificada vem só da execução de ferramentas. O texto do modelo não entra no contexto como evidência. Cada item guarda o nome da ferramenta, os argumentos, o resultado original, o instante, a duração, o status e o agente. Falha de ferramenta também fica registrada. A investigação só termina como `completed` quando existe evidência com status `ok`.

O contexto enviado ao Diagnostic Agent é JSON válido. Listas longas e textos longos são reduzidos por omissão de campos, sem cortar um objeto no meio da serialização. O relatório publicado usa a evidência original do contexto, não a paráfrase do modelo.

## Relatório

`report` contém:

- `investigationId` e `incident`, o pedido original
- `status`
- `agentsExecuted`
- `summary` e `diagnosis`
- `issues`, inferências com confiança
- `evidence`, resultado canônico das ferramentas
- `possibleCauses` e `hypotheses`, a mesma lista de causas não confirmadas
- `contradictions`
- `missingEvidence`
- `recommendations`
- `limitations`

Sem evidência `ok`, as recomendações pedem nova coleta e não confirmam uma correção. Contradições devolvidas pelo modelo são preservadas.

## Rastro

`trace` acompanha a resposta HTTP. Não há plataforma externa de observabilidade.

- `decisions`: ação, agente, motivo e duração da decisão
- `agents`: id, status, resumo e duração
- `tools`: ferramenta, status e duração
- `limitsHit` e `errors`
- `stopReason`

O stderr repete esses eventos em linhas JSON com `investigationId`. `operation: stop` fecha a investigação. `operation: limit` marca limite de agentes ou de iterações.

## MCP e simulador

A API sobe um único cliente MCP em stdio. `GET /health` responde 200 e informa se o cliente está `up` ou `down`. `GET /ready` responde 503 enquanto o cliente não está conectado. Se o processo filho termina, o cliente deixa de se anunciar como conectado e `/ready` volta a 503. O gancho `onClose` chama `close()` do cliente.

Uma falha de ferramenta, um argumento rejeitado pelo schema ou a queda do processo durante a investigação viram evidência `error`. Isso não autoriza o diagnóstico a inventar um incidente.

`INFRA_SOURCE=mock` usa o snapshot fixo. `INFRA_SOURCE=simulator` carrega um cenário na subida. O stderr do MCP registra `infraSource` e `infraScenario`. Os cenários implementados são `healthy-network`, `intermittent-connectivity`, `device-offline`, `network-congestion`, `dns-failure` e `multiple-incidents`.

O inventário tem `router-01`, `switch-01`, `switch-02`, `ap-01`, `ap-02` e `server-01`. Os sinais usados na demonstração são:

- intermitência: `switch-02` `Gi1/0/1` com 12% de perda, 40 erros e 18 descartes
- access point: `ap-02` offline, ping inalcançável, alerta `alert-ap-02-offline`
- congestionamento: `server-01` `eth0` com utilização 96, CPU 91, memória 88 e RTT 48 ms
- incidentes simultâneos: os três sinais no mesmo snapshot
- DNS: alerta `alert-dns-failure` com os dispositivos ainda alcançáveis; não há métrica de resolvedor além de log e alerta

As ferramentas declaram `readOnlyHint`. Elas não executam ping do sistema operacional nem alteram o snapshot.

## Limites e falhas

Cada investigação começa com 5 agentes, 6 iterações, 16 chamadas ao modelo, 90 segundos por chamada, 4 ferramentas por agente e 10.000 caracteres na mensagem. Esses valores ficam em `investigationLimits`.

Se o tempo de uma chamada estoura antes de qualquer agente, a API responde 504. Se o Gemini está indisponível, sem configuração ou limitado por HTTP 429 antes de qualquer agente, a API responde 503. Se a falha acontece depois, ou se o limite estoura, a API responde 200 com status `inconclusive` e um relatório montado a partir do contexto. Quando o modelo não consegue produzir o diagnóstico, o relatório também sai só do contexto.

## Provedor

`GeminiProvider` é o único módulo que importa `@google/genai`. O timeout de cada chamada usa `AbortSignal`. Uma chamada abortada localmente vira HTTP 504. Indisponibilidade do provedor, inclusive HTTP 429, continua HTTP 503, sem retry. Trocar o fornecedor significa implementar outro `AIProvider`.
