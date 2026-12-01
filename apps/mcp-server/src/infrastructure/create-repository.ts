import type { InfrastructureRepository } from "./infrastructure.repository.js";
import { MockInfrastructureRepository } from "./mock-infrastructure.repository.js";
import { SimulatedInfrastructureRepository } from "./simulated-infrastructure.repository.js";

export function createRepositoryFromEnv(env: NodeJS.ProcessEnv = process.env): InfrastructureRepository {
  const source = (env.INFRA_SOURCE ?? "").trim();
  if (source === "" || source === "mock") {
    return new MockInfrastructureRepository();
  }
  if (source !== "simulator") {
    throw new Error(`INFRA_SOURCE inválido: ${source}`);
  }
  const scenario = (env.INFRA_SCENARIO ?? "").trim();
  return new SimulatedInfrastructureRepository(scenario === "" ? "healthy-network" : scenario);
}
