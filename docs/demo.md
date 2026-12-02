# Demonstração

Roteiro de terminal para uma apresentação de 3 a 5 minutos. O cenário de vitrine é `multiple-incidents`: access point `ap-02` offline, perda de pacotes em `switch-02` `Gi1/0/1` e utilização alta em `server-01` `eth0`. A reserva curta, se a cota do Gemini acabar, é `device-offline`.

## Preparar

Na raiz do monorepo, com Node.js 22 e pnpm 10:

```powershell
pnpm install
Copy-Item .env.example .env
```

No `.env`:

```text
GEMINI_API_KEY=sua-chave
GEMINI_MODEL=gemini-3.8-flash
PORT=3000
INFRA_SOURCE=simulator
INFRA_SCENARIO=multiple-incidents
```

## Subir

```powershell
pnpm dev
```

No stderr do MCP, a linha de boot deve mostrar `infraSource` `simulator` e `infraScenario` `multiple-incidents`.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/ready
```

A resposta esperada é `status: ready` e `mcp: up`.

## Pedir a investigação

```powershell
Invoke-RestMethod http://127.0.0.1:3000/chat -Method Post -ContentType "application/json" -Body '{"message":"Investigate the current infrastructure and identify all relevant issues."}'
```

No JSON, mostre nesta ordem:

1. `trace.decisions`: quais agentes foram escolhidos e o motivo.
2. `trace.tools`: `ping_host`, `get_interface_metrics` e `get_device_status` ou `get_active_alerts`, com status e duração.
3. `report.evidence`: os três sinais do simulador.
   - `ap-02` com `reachable: false` ou `status: offline`, e o alerta `alert-ap-02-offline`
   - `switch-02` `Gi1/0/1` com `packet_loss_percent` 12, `errors` 40 e `discards` 18
   - `server-01` `eth0` com `utilization` 96, CPU 91 e memória 88
4. `report.issues`: inferências, não medições.
5. `report.missingEvidence` ou `possibleCauses`: o que o simulador não explica, como a causa física da queda do access point.
6. `report.contradictions`, quando o texto do modelo conflitar com a evidência.

`status: completed` exige pelo menos uma evidência com status `ok`. Sem isso, o status fica `inconclusive` e a recomendação pede coleta, sem confirmar um incidente.

## Encerrar

Interrompa `pnpm dev` com Ctrl+C. O processo filho do MCP termina junto com a API.

## Se a cota do Gemini falhar

A API responde 503 com `error: unavailable` e não devolve um diagnóstico. Para mostrar o mesmo fluxo sem a API do modelo:

```powershell
pnpm exec vitest run apps/api/src/investigation.scenarios.test.ts
```

Esse teste sobe o simulador real e um provedor scriptado. Ele cobre rede saudável, conectividade intermitente, access point offline, congestionamento, incidentes simultâneos, argumento inválido e queda do MCP.

## Reserva curta

Reinicie a API com `INFRA_SCENARIO=device-offline` e envie:

```text
Investigate why an access point is unavailable.
```

A evidência deve mostrar `ap-02` offline e o alerta `alert-ap-02-offline`, sem uma causa física inventada.
