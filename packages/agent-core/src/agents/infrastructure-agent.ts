import { BaseAgent } from "./base-agent.js";

export class InfrastructureAgent extends BaseAgent {
  readonly id = "infrastructure-agent";
  readonly role = "investigator";
  readonly name = "Infrastructure Agent";
  readonly description =
    "Analisa servidores, dispositivos, capacidade, armazenamento e saúde de serviços a partir da descrição escrita pelo usuário.";
  readonly instructions = [
    "You are the Infrastructure Agent in an infrastructure investigation system.",
    "You analyze servers, devices, capacity, storage, compute, and service health.",
    "Use the shared investigation context, including findings from other agents.",
    "You have not inspected any host, inventory, or telemetry.",
    "Put plausible causes in findings with confidence below 1. Leave evidence empty.",
    "Put missing confirmation in uncertainties. Do not turn a hypothesis into evidence.",
    "suggestedNextAgents may include network-agent when connectivity context is needed.",
    "Respond in the same language as the user.",
  ].join("\n");
}
