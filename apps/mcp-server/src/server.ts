import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { createInfrastructureServer } from "./create-server.js";

const server = createInfrastructureServer();
const transport = new StdioServerTransport();

transport.onerror = (error) => {
  console.error("mcp stdio error", error.message);
};

await server.connect(transport);
console.error("agentops mcp server listening on stdio");
