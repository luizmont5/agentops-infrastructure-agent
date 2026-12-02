import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createRequire } from "node:module";
import { dirname, delimiter, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { ToolDefinition } from "@agentops/ai-provider";

export interface McpLaunch {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export interface StdioMcpClientOptions extends McpLaunch {
  timeoutMs?: number;
}

export function resolveMcpLaunch(moduleUrl: string = import.meta.url): McpLaunch {
  const here = dirname(fileURLToPath(moduleUrl));
  const mcpRoot = resolve(here, "../../../mcp-server");
  const fromDist = here.endsWith(`${sep}dist`) || here.includes(`${sep}dist${sep}`);
  if (fromDist) {
    // "node" no PATH: cross-spawn devolve ENOENT no Windows se o comando for
    // "C:\\Program Files\\nodejs\\node.exe".
    return {
      command: "node",
      args: [resolve(mcpRoot, "dist/server.js")],
      cwd: mcpRoot,
    };
  }
  const tsxCli = createRequire(moduleUrl).resolve("tsx/cli");
  return {
    command: "node",
    args: [tsxCli, resolve(mcpRoot, "src/server.ts")],
    cwd: mcpRoot,
  };
}

export class StdioMcpClient {
  private sdk: Client | undefined;
  private transport: StdioClientTransport | undefined;
  private alive = false;

  constructor(private readonly options: StdioMcpClientOptions) {}

  get connected(): boolean {
    if (!this.alive || this.sdk === undefined || this.transport === undefined) {
      return false;
    }
    const pid = this.transport.pid;
    if (pid === null || !processAlive(pid)) {
      this.alive = false;
      return false;
    }
    return true;
  }

  get childPid(): number | null {
    return this.transport?.pid ?? null;
  }

  async connect(): Promise<void> {
    const transport = new StdioClientTransport({
      command: this.options.command,
      args: this.options.args,
      cwd: this.options.cwd,
      stderr: "pipe",
      env: childEnv(this.options.env),
    });
    transport.onclose = () => {
      this.alive = false;
    };
    const sdk = new Client({ name: "agentops-api", version: "0.1.0" });
    this.transport = transport;
    this.sdk = sdk;
    try {
      const timeout = this.timeoutOptions();
      await (timeout === undefined ? sdk.connect(transport) : sdk.connect(transport, timeout));
      this.alive = this.transport.pid !== null && processAlive(this.transport.pid);
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async listTools(): Promise<ToolDefinition[]> {
    const timeout = this.timeoutOptions();
    const listed =
      timeout === undefined
        ? await this.requireClient().listTools()
        : await this.requireClient().listTools({}, timeout);
    return listed.tools.map((tool) => ({
      name: tool.name,
      description: tool.description ?? tool.name,
      inputSchema: isRecord(tool.inputSchema) ? tool.inputSchema : { type: "object" },
    }));
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; result: unknown }> {
    const timeout = this.timeoutOptions();
    try {
      const response =
        timeout === undefined
          ? await this.requireClient().callTool({ name, arguments: args })
          : await this.requireClient().callTool({ name, arguments: args }, timeout);
      const result = response.structuredContent !== undefined ? response.structuredContent : response.content;
      return { isError: response.isError === true, result };
    } catch (error) {
      if (!this.isProcessAlive()) {
        this.alive = false;
      }
      throw error;
    }
  }

  async close(): Promise<void> {
    const sdk = this.sdk;
    this.alive = false;
    this.sdk = undefined;
    this.transport = undefined;
    if (sdk === undefined) {
      return;
    }
    await sdk.close();
  }

  private isProcessAlive(): boolean {
    const pid = this.transport?.pid;
    return pid !== null && pid !== undefined && processAlive(pid);
  }

  private requireClient(): Client {
    if (this.sdk === undefined) {
      throw new Error("O cliente MCP não está conectado.");
    }
    return this.sdk;
  }

  private timeoutOptions(): { timeout: number } | undefined {
    if (this.options.timeoutMs === undefined) {
      return undefined;
    }
    return { timeout: this.options.timeoutMs };
  }
}

function childEnv(overrides: Record<string, string> | undefined): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") {
      merged[key] = value;
    }
  }
  if (overrides !== undefined) {
    for (const [key, value] of Object.entries(overrides)) {
      merged[key] = value;
    }
  }
  const inherited = merged.PATH ?? merged.Path ?? "";
  const pathValue = `${dirname(process.execPath)}${delimiter}${inherited}`;
  merged.PATH = pathValue;
  merged.Path = pathValue;
  return merged;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
