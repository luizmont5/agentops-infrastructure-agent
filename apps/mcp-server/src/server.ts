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
    return createRepositoryFromEnv();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Falha ao criar o repositório.");
    process.exit(1);
  }
}
