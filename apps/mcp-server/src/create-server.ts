import { McpServer } from "@modelcontextprotocol/server";

import { MockInfrastructureRepository } from "./infrastructure/mock-infrastructure.repository.js";
import type { InfrastructureRepository } from "./infrastructure/infrastructure.repository.js";
import { registerDeviceTools } from "./tools/device.tools.js";
import { registerDiagnosticTools } from "./tools/diagnostic.tools.js";
import { registerNetworkTools } from "./tools/network.tools.js";

export const TOOL_NAMES = [
  "ping_host",
  "get_network_topology",
  "get_device_status",
  "get_interface_metrics",
  "get_device_logs",
  "get_active_alerts",
  "run_diagnostic",
] as const;

export function createInfrastructureServer(repository: InfrastructureRepository = new MockInfrastructureRepository()): McpServer {
  const server = new McpServer({ name: "agentops-mcp-server", version: "0.1.0" });
  registerNetworkTools(server, repository);
  registerDeviceTools(server, repository);
  registerDiagnosticTools(server, repository);
  return server;
}
