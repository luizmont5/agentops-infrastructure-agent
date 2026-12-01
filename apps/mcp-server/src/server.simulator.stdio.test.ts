import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

interface JsonRpcMessage {
  id?: number;
  result?: {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string };
}

describe("stdio MCP server com simulador", () => {
  it("responde ping e status do cenário device-offline", async () => {
    const child = spawn("pnpm", ["exec", "tsx", "src/server.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { ...process.env, INFRA_SOURCE: "simulator", INFRA_SCENARIO: "device-offline" },
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    const lines: JsonRpcMessage[] = [];
    const readers = createInterface({ input: child.stdout! });
    readers.on("line", (line) => {
      if (line.trim()) {
        lines.push(JSON.parse(line) as JsonRpcMessage);
      }
    });
    const send = (message: unknown) => {
      child.stdin!.write(`${JSON.stringify(message)}\n`);
    };
    const waitFor = async (id: number) => {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const found = lines.find((message) => message.id === id);
        if (found) {
          return found;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`mensagem não recebida: ${JSON.stringify(lines)}`);
    };

    try {
      send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "vitest", version: "0.1.0" },
        },
      });
      expect((await waitFor(1)).error).toBeUndefined();
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ping_host", arguments: { device_id: "ap-02" } },
      });
      expect((await waitFor(2)).result?.structuredContent).toEqual({
        device_id: "ap-02",
        reachable: false,
        rtt_ms: null,
      });
      send({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_device_status", arguments: { device_id: "ap-02" } },
      });
      expect((await waitFor(3)).result?.structuredContent).toMatchObject({
        device_id: "ap-02",
        status: "offline",
        ip_address: "10.10.0.12",
      });
    } finally {
      child.kill();
      await once(child, "exit");
      readers.close();
    }
  }, 20000);
});
