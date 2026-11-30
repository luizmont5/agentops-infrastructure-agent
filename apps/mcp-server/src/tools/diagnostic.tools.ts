import type { McpServer } from "@modelcontextprotocol/server";

import type { InfrastructureRepository } from "../infrastructure/infrastructure.repository.js";
import { deviceIdSchema } from "./schemas.js";
import { toolError, toolSuccess } from "./tool-result.js";

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

export function registerDiagnosticTools(server: McpServer, repository: InfrastructureRepository): void {
  server.registerTool(
    "run_diagnostic",
    {
      description: "Executa verificações determinísticas de status, interfaces, alertas e logs de um dispositivo.",
      inputSchema: deviceIdSchema,
      annotations: readOnly,
    },
    async ({ device_id }) => {
      const device = repository.getDevice(device_id);
      if (!device) {
        return toolError({ code: "device_not_found", device_id });
      }
      const interfaces = repository.listInterfaces(device_id) ?? [];
      const alerts = repository.getActiveAlerts(device_id) ?? [];
      const logs = repository.getLogs(device_id) ?? [];
      const issues: Array<{ code: string; message: string }> = [];

      if (device.status === "offline") {
        issues.push({ code: "device_offline", message: `${device_id} está offline` });
      }
      for (const entry of interfaces) {
        if (entry.errors > 0) {
          issues.push({
            code: "interface_errors",
            message: `${entry.interface_name} registrou ${entry.errors} erros`,
          });
        }
      }
      for (const alert of alerts) {
        issues.push({ code: "active_alert", message: alert.message });
      }

      return toolSuccess({
        device_id,
        overall_status: issues.length === 0 ? "healthy" : "degraded",
        issues,
        evidence: { device, interfaces, alerts, logs },
      });
    },
  );
}
