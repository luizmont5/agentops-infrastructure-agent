import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { createInfrastructureServer } from "./create-server.js";
import { createRepositoryFromEnv } from "./infrastructure/create-repository.js";

const server = createInfrastructureServer(openRepository());
const transport = new StdioServerTransport();

transport.onerror = (error) => {
  console.error("mcp stdio error", error.message);
};

await server.connect(transport);
console.error("agentops mcp server listening on stdio");

function openRepository() {
  try {
    const repository = createRepositoryFromEnv();
    const source = (process.env.INFRA_SOURCE ?? "").trim();
    console.error(
      JSON.stringify({
        component: "mcp-server",
        operation: "boot",
        infraSource: source === "" ? "mock" : source,
        infraScenario: (process.env.INFRA_SCENARIO ?? "").trim(),
      }),
    );
    return repository;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Falha ao criar o repositório.");
    process.exit(1);
  }
}
