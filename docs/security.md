# Segurança do MVP

O ambiente atual é simulado e local. Estas notas descrevem o que o código faz hoje.

## Chave e variáveis

`GEMINI_API_KEY` é lida de `.env` ou do ambiente do processo. `.env` e `.env.*` estão no `.gitignore`, com exceção de `.env.example`, que não contém segredo. A chave não é escrita em log, no relatório nem no rastro.

No plano gratuito, a Google pode usar o conteúdo enviado para melhorar os produtos. Não envie dados reais de redes ou de clientes.

Não há retry automático quando o Gemini responde HTTP 429. A falha volta como provedor indisponível e não é convertida em diagnóstico.

## Ferramentas

As sete ferramentas do MCP são somente leitura. Cada registro usa `readOnlyHint: true`, `destructiveHint: false` e `openWorldHint: false`. Elas consultam o repositório em memória. Não há SNMP, SSH, ping do sistema operacional nem alteração de dispositivo.

Cada agente investigador só recebe as ferramentas da própria lista:

- `network-agent`: `ping_host`, `get_interface_metrics`, `get_network_topology`, `run_diagnostic`
- `infrastructure-agent`: `get_device_status`, `get_device_logs`, `get_active_alerts`, `run_diagnostic`
- `diagnostic-agent`: nenhuma

Uma chamada fora da lista ou acima de 4 execuções por agente volta como erro de ferramenta e não chega ao repositório.

## Entrada

`POST /chat` aceita apenas o campo `message`, texto não vazio e com no máximo 10.000 caracteres. JSON malformado responde 400. Os argumentos das ferramentas passam pelos schemas Zod do servidor MCP. Argumento inválido fica registrado como evidência de erro.

## Processo MCP

A API escuta em `127.0.0.1`. O servidor MCP não abre porta: a API o inicia em stdio e o encerra no fechamento do processo. Se o filho termina antes, `/ready` passa a responder 503.

## Limite do simulador

Os dispositivos, métricas, logs e alertas são inventário fixo. Um relatório sobre esse ambiente não descreve uma rede de produção. Não há autenticação, persistência nem controle de acesso entre usuários: quem alcança a porta local pode pedir uma investigação.
