import { createDefaultOrchestrator } from "@agentops/agent-core";
import type { AIProvider } from "@agentops/ai-provider";
import { describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { resolveMcpLaunch, StdioMcpClient } from "./stdio-mcp-client.js";

describe("StdioMcpClient", () => {
  it("descobre as ferramentas e executa ping e status", async () => {
    const client = new StdioMcpClient({ ...resolveMcpLaunch(), timeoutMs: 15_000, env: { INFRA_SOURCE: "mock" } });
    await client.connect();
    try {
      const names = (await client.listTools()).map((tool) => tool.name).sort();
      expect(names).toEqual([
        "get_active_alerts",
        "get_device_logs",
        "get_device_status",
        "get_interface_metrics",
        "get_network_topology",
        "ping_host",
        "run_diagnostic",
      ]);

      const ping = await client.callTool("ping_host", { device_id: "router-01" });
      expect(ping.isError).toBe(false);
      expect(ping.result).toMatchObject({ device_id: "router-01", reachable: true });

      const status = await client.callTool("get_device_status", { device_id: "router-01" });
      expect(status.result).toMatchObject({ device_id: "router-01", status: "online" });

      const missing = await client.callTool("get_device_status", { device_id: "missing" });
      expect(missing.isError).toBe(true);
      expect(missing.result).toMatchObject({ code: "device_not_found" });
    } finally {
      await client.close();
      expect(client.connected).toBe(false);
    }
  });

  it("falha ao iniciar um script ausente e encerra o processo", async () => {
    const client = new StdioMcpClient({
      command: "node",
      args: ["C:/projetos/agentops/missing-mcp-server.js"],
      cwd: process.cwd(),
      timeoutMs: 5_000,
    });

    await expect(client.connect()).rejects.toThrow();
    expect(client.connected).toBe(false);
    await client.close();
  });

  it("encerra o processo filho quando a API fecha", async () => {
    const mcp = new StdioMcpClient({ ...resolveMcpLaunch(), timeoutMs: 15_000, env: { INFRA_SOURCE: "mock" } });
    await mcp.connect();
    const pid = mcp.childPid;
    expect(pid).toEqual(expect.any(Number));
    expect(isAlive(pid!)).toBe(true);

    const provider: AIProvider = {
      id: "fake",
      model: "fake-model",
      async generate() {
        return { text: "{}", provider: "fake", model: "fake-model" };
      },
    };
    const app = createApp({
      orchestrator: createDefaultOrchestrator(provider),
      mcpStatus: () => (mcp.connected ? "up" : "down"),
    });
    app.addHook("onClose", async () => {
      await mcp.close();
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    await app.close();

    await waitUntilDead(pid!);
    expect(mcp.connected).toBe(false);
    expect(isAlive(pid!)).toBe(false);
  });
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilDead(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!isAlive(pid)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`processo MCP ${pid} continua ativo`);
}
