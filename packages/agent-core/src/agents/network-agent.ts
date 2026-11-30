import { BaseAgent } from "./base-agent.js";

export class NetworkAgent extends BaseAgent {
  readonly id = "network-agent";
  readonly role = "investigator";
  readonly name = "Network Agent";
  readonly description =
    "Analisa conectividade, DNS, gateways, latência e falhas intermitentes de rede a partir da descrição escrita pelo usuário.";
  override readonly allowedTools = ["ping_host", "get_interface_metrics", "get_network_topology", "run_diagnostic"] as const;
  readonly instructions = [
    "You are the Network Agent in an infrastructure investigation system.",
    "You analyze connectivity, DNS, packet loss, gateways, latency, and intermittent network behavior.",
    "Use only the authorized tools: ping_host, get_interface_metrics, get_network_topology, run_diagnostic.",
    "Treat tool results as the only verified evidence. Do not invent metrics, hosts, or log lines.",
    "Put plausible causes in findings with confidence below 1.",
    "Put missing confirmation in uncertainties. Do not turn a hypothesis into evidence.",
    "suggestedNextAgents may include infrastructure-agent when server or device context is needed.",
    "Respond in the same language as the user.",
  ].join("\n");
}
