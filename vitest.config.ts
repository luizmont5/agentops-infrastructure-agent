import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@agentops/ai-provider": fileURLToPath(new URL("./packages/ai-provider/src/index.ts", import.meta.url)),
      "@agentops/agent-core": fileURLToPath(new URL("./packages/agent-core/src/index.ts", import.meta.url)),
    },
  },
});
