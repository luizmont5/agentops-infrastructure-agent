import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

interface JsonRpcMessage {
  id?: number;
  result?: {
    tools?: Array<{ name: string }>;
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string };
}

function startServer() {
  const child = spawn("pnpm", ["exec", "tsx", "src/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, INFRA_SOURCE: "mock" },
    stdio: ["pipe", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const lines: JsonRpcMessage[] = [];
  const readers = createInterface({ input: child.stdout! });
  readers.on("line", (line) => {
    if (!line.trim()) {
      return;
    }
    lines.push(JSON.parse(line) as JsonRpcMessage);
  });

  function send(message: unknown): void {
    child.stdin!.write(`${JSON.stringify(message)}\n`);
  }

  async function waitFor(predicate: (message: JsonRpcMessage) => boolean): Promise<JsonRpcMessage> {
    const existing = lines.find(predicate);
    if (existing) {
      return existing;
    }
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const found = lines.find(predicate);
      if (found) {
        return found;
      }
    }
    throw new Error(`mensagem não recebida: ${JSON.stringify(lines)}`);
  }

  return { child, send, waitFor, readers };
}

describe("stdio MCP server", () => {
  it("lista as sete ferramentas, trata erro e continua respondendo", async () => {
    const session = startServer();
    session.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "vitest", version: "0.1.0" },
      },
    });
    const initialized = await session.waitFor((message) => message.id === 1);
    expect(initialized.error).toBeUndefined();
    session.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    session.send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const listed = await session.waitFor((message) => message.id === 2);
    expect(listed.result?.tools?.map((tool) => tool.name).sort()).toEqual([
      "get_active_alerts",
      "get_device_logs",
      "get_device_status",
      "get_interface_metrics",
      "get_network_topology",
      "ping_host",
      "run_diagnostic",
    ]);

    session.send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_device_status", arguments: { device_id: "router-01" } },
    });
    const online = await session.waitFor((message) => message.id === 3);
    expect(online.result?.structuredContent).toMatchObject({ device_id: "router-01", status: "online", cpu_usage: 42 });

    session.send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_device_status", arguments: { device_id: "missing" } },
    });
    const missing = await session.waitFor((message) => message.id === 4);
    expect(missing.result?.isError).toBe(true);
    expect(missing.result?.structuredContent).toMatchObject({ code: "device_not_found", device_id: "missing" });

    session.send({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "get_device_status", arguments: { device_id: "" } },
    });
    const invalid = await session.waitFor((message) => message.id === 5);
    expect(invalid.error ?? invalid.result?.isError).toBeTruthy();

    session.send({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "get_device_status", arguments: { device_id: "ap-02" } },
    });
    const offline = await session.waitFor((message) => message.id === 6);
    expect(offline.result?.structuredContent).toMatchObject({ device_id: "ap-02", status: "offline" });

    session.send({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "get_interface_metrics", arguments: { device_id: "router-01", interface_name: "GigabitEthernet0/0" } },
    });
    const metrics = await session.waitFor((message) => message.id === 7);
    expect(metrics.result?.structuredContent).toMatchObject({ errors: 0, utilization: 35 });

    session.send({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "get_interface_metrics", arguments: { device_id: "router-01", interface_name: "missing" } },
    });
    const missingInterface = await session.waitFor((message) => message.id === 8);
    expect(missingInterface.result?.structuredContent).toMatchObject({ code: "interface_not_found" });

    session.send({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "get_network_topology", arguments: {} } });
    const topology = await session.waitFor((message) => message.id === 9);
    expect(topology.result?.structuredContent).toMatchObject({
      links: expect.arrayContaining([
        expect.objectContaining({ from_device_id: "router-01", to_device_id: "switch-01" }),
      ]),
    });

    session.send({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "get_device_logs", arguments: { device_id: "ap-02" } },
    });
    const logs = await session.waitFor((message) => message.id === 10);
    expect(logs.result?.structuredContent).toMatchObject({
      logs: [{ message: "Access point unreachable" }],
    });

    session.send({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "get_active_alerts", arguments: {} } });
    const alerts = await session.waitFor((message) => message.id === 11);
    expect(alerts.result?.structuredContent).toMatchObject({
      alerts: [{ alert_id: "alert-ap-02-offline" }],
    });

    session.send({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "run_diagnostic", arguments: { device_id: "ap-02" } },
    });
    const diagnostic = await session.waitFor((message) => message.id === 12);
    expect(diagnostic.result?.structuredContent).toMatchObject({
      overall_status: "degraded",
      issues: expect.arrayContaining([
        { code: "device_offline", message: "ap-02 está offline" },
        { code: "active_alert", message: "Access point ap-02 is offline" },
      ]),
    });

    session.send({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "ping_host", arguments: { device_id: "router-01" } },
    });
    const ping = await session.waitFor((message) => message.id === 13);
    expect(ping.result?.structuredContent).toEqual({ device_id: "router-01", reachable: true, rtt_ms: 8 });

    expect(session.child.exitCode).toBeNull();
    session.child.kill();
    await once(session.child, "exit");
    session.readers.close();
  }, 20000);
});
