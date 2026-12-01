import { InMemoryInfrastructureRepository } from "./in-memory-infrastructure.repository.js";
import { getScenario } from "./simulator/scenarios.js";

export class SimulatedInfrastructureRepository extends InMemoryInfrastructureRepository {
  readonly scenarioId: string;

  constructor(scenarioId: string) {
    const snapshot = getScenario(scenarioId);
    if (snapshot === undefined) {
      throw new Error(`INFRA_SCENARIO inválido: ${scenarioId}`);
    }
    super(snapshot);
    this.scenarioId = scenarioId;
  }
}
