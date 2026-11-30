import type { McpServer } from "@modelcontextprotocol/server";

import type { InfrastructureRepository } from "../infrastructure/infrastructure.repository.js";
import { activeAlertsInputSchema, deviceIdSchema, interfaceMetricsInputSchema } from "./schemas.js";
import { toolError, toolSuccess } from "./tool-result.js";

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

export function registerDeviceTools(server: McpServer, repository: InfrastructureRepository): void {
  server.registerTool(
    "get_device_status",
    {
      description: "Consulta o estado de um dispositivo cadastrado.",
      inputSchema: deviceIdSchema,
      annotations: readOnly,
    },
    async ({ device_id }) => {
      const device = repository.getDevice(device_id);
      if (!device) {
        return toolError({ code: "device_not_found", device_id });
      }
      return toolSuccess(device);
    },
  );

  server.registerTool(
    "get_interface_metrics",
    {
      description: "Consulta tráfego, erros e utilização de uma interface cadastrada.",
      inputSchema: interfaceMetricsInputSchema,
      annotations: readOnly,
    },
    async ({ device_id, interface_name }) => {
      if (!repository.getDevice(device_id)) {
        return toolError({ code: "device_not_found", device_id });
      }
      const metrics = repository.getInterface(device_id, interface_name);
      if (!metrics) {
        return toolError({ code: "interface_not_found", device_id, interface_name });
      }
      return toolSuccess(metrics);
    },
  );

  server.registerTool(
    "get_device_logs",
    {
      description: "Consulta os registros de eventos de um dispositivo cadastrado.",
      inputSchema: deviceIdSchema,
      annotations: readOnly,
    },
    async ({ device_id }) => {
      const logs = repository.getLogs(device_id);
      if (!logs) {
        return toolError({ code: "device_not_found", device_id });
      }
      return toolSuccess({ device_id, logs });
    },
  );

  server.registerTool(
    "get_active_alerts",
    {
      description: "Consulta alertas ativos. Com device_id, restringe ao dispositivo cadastrado.",
      inputSchema: activeAlertsInputSchema,
      annotations: readOnly,
    },
    async ({ device_id }) => {
      const alerts = repository.getActiveAlerts(device_id);
      if (!alerts) {
        return toolError({ code: "device_not_found", device_id: device_id ?? "" });
      }
      return toolSuccess(device_id === undefined ? { alerts } : { device_id, alerts });
    },
  );
}
