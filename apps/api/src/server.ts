import { GeminiProvider } from "@agentops/ai-provider";
import { createDefaultOrchestrator, investigationLimits } from "@agentops/agent-core";
import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "./app.js";
import { McpToolExecutor } from "./mcp/mcp-tool-executor.js";
import { resolveMcpLaunch, StdioMcpClient } from "./mcp/stdio-mcp-client.js";

loadEnv({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env"),
});

const mcp = new StdioMcpClient({ ...resolveMcpLaunch(), timeoutMs: investigationLimits.toolTimeoutMs });
let mcpUp = false;
try {
  await mcp.connect();
  mcpUp = true;
} catch (error) {
  console.error("mcp client failed to connect", error);
}

const app = createApp({
  orchestrator: createDefaultOrchestrator(
    new GeminiProvider(),
    undefined,
    mcpUp ? new McpToolExecutor(mcp) : undefined,
  ),
  logger: true,
  mcpStatus: () => (mcpUp && mcp.connected ? "up" : "down"),
});

app.addHook("onClose", async () => {
  await mcp.close();
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => {
      process.exit(0);
    });
  });
}

try {
  await app.listen({ port: readPort(process.env.PORT), host: "127.0.0.1" });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exit(1);
}

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim() === "") {
    return 3000;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT deve ser um inteiro entre 1 e 65535.");
  }
  return port;
}
