import { GeminiProvider } from "@agentops/ai-provider";
import { createDefaultOrchestrator } from "@agentops/agent-core";
import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "./app.js";

loadEnv({
  path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env"),
});

const app = createApp({
  orchestrator: createDefaultOrchestrator(new GeminiProvider()),
  logger: true,
});

try {
  await app.listen({ port: readPort(process.env.PORT), host: "127.0.0.1" });
} catch (error) {
  app.log.error(error);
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
