import { BaseAgent } from "./base-agent.js";

export class InfrastructureAgent extends BaseAgent {
  readonly id = "infrastructure-agent";
  readonly role = "investigator";
  readonly name = "Infrastructure Agent";
  readonly description =
    "Analisa servidores, dispositivos, capacidade, armazenamento e saúde de serviços a partir da descrição escrita pelo usuário.";
  override readonly allowedTools = ["get_device_status", "get_device_logs", "get_active_alerts", "run_diagnostic"] as const;
  readonly instructions = [
    "You are the Infrastructure Agent in an infrastructure investigation system.",
    "You analyze servers, devices, capacity, storage, compute, and service health.",
    "Use only the authorized tools: get_device_status, get_device_logs, get_active_alerts, run_diagnostic.",
    "Treat tool results as the only verified evidence. Do not invent metrics, hosts, or log lines.",
    "Put plausible causes in findings with confidence below 1.",
    "Put missing confirmation in uncertainties. Do not turn a hypothesis into evidence.",
    "suggestedNextAgents may include network-agent when connectivity context is needed.",
    "Respond in the same language as the user.",
  ].join("\n");
}
