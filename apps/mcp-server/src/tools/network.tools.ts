import type { McpServer } from "@modelcontextprotocol/server";

import type { InfrastructureRepository } from "../infrastructure/infrastructure.repository.js";
import { deviceIdSchema, emptyInputSchema } from "./schemas.js";
import { toolError, toolSuccess } from "./tool-result.js";

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

export function registerNetworkTools(server: McpServer, repository: InfrastructureRepository): void {
  server.registerTool(
    "ping_host",
    {
      description: "Simula conectividade de um dispositivo cadastrado. Não executa o ping do sistema operacional.",
      inputSchema: deviceIdSchema,
      annotations: readOnly,
    },
    async ({ device_id }) => {
      const result = repository.ping(device_id);
      if (!result) {
        return toolError({ code: "device_not_found", device_id });
      }
      return toolSuccess(result);
    },
  );

  server.registerTool(
    "get_network_topology",
    {
      description: "Lista dispositivos cadastrados e as conexões entre eles.",
      inputSchema: emptyInputSchema,
      annotations: readOnly,
    },
    async () => toolSuccess(repository.getTopology()),
  );
}
