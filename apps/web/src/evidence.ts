import type { Evidence, InvestigationResult } from "./types/api.js";
import type { SessionRecord, SessionSuccess } from "./session/store.js";

export interface TopologyDevice {
  device_id: string;
  name?: string;
  type?: string;
  status?: string;
  ip_address?: string;
  [key: string]: unknown;
}

export interface TopologyLink {
  from_device_id: string;
  to_device_id: string;
  status?: string;
}

export interface TopologyView {
  investigationId: string;
  devices: TopologyDevice[];
  links: TopologyLink[];
}

export function successes(records: SessionRecord[]): SessionSuccess[] {
  return records.filter((record): record is SessionSuccess => record.kind === "result");
}

export function selectedResult(records: SessionRecord[], selectedId: string | undefined): SessionSuccess | undefined {
  const chosen = successes(records).find((record) => record.id === selectedId);
  return chosen ?? successes(records)[0];
}

export function collectEvidence(records: SessionRecord[]): Evidence[] {
  return successes(records).flatMap((record) => record.result.report.evidence);
}

export function latestTopology(records: SessionRecord[], selectedId: string | undefined): TopologyView | undefined {
  const ordered = [...successes(records)].sort((left, right) => {
    if (left.id === selectedId) {
      return -1;
    }
    if (right.id === selectedId) {
      return 1;
    }
    return 0;
  });
  for (const record of ordered) {
    const found = topologyFromResult(record.result);
    if (found !== undefined) {
      return { investigationId: record.result.report.investigationId, ...found };
    }
  }
  return undefined;
}

export function deviceEvidence(records: SessionRecord[], deviceId: string): Evidence[] {
  return collectEvidence(records).filter((item) => deviceIdOf(item) === deviceId);
}

export function toolRows(records: SessionRecord[]): Array<{ name: string; status: "ok" | "error"; agentId: string; elapsedMs: number }> {
  const rows = new Map<string, { name: string; status: "ok" | "error"; agentId: string; elapsedMs: number }>();
  const chronological = [...successes(records)].reverse();
  for (const record of chronological) {
    for (const tool of record.result.trace.tools) {
      rows.set(tool.toolName, {
        name: tool.toolName,
        status: tool.status,
        agentId: tool.agentId,
        elapsedMs: tool.elapsedMs,
      });
    }
    for (const item of record.result.report.evidence) {
      if (item.toolName === undefined) {
        continue;
      }
      rows.set(item.toolName, {
        name: item.toolName,
        status: item.status === "ok" ? "ok" : "error",
        agentId: item.sourceAgentId,
        elapsedMs: item.durationMs ?? 0,
      });
    }
  }
  return [...rows.values()];
}

function topologyFromResult(result: InvestigationResult): Omit<TopologyView, "investigationId"> | undefined {
  for (const item of result.report.evidence) {
    if (item.toolName !== "get_network_topology" || item.status !== "ok") {
      continue;
    }
    const parsed = readTopology(item.result);
    if (parsed !== undefined) {
      return parsed;
    }
  }
  return undefined;
}

function readTopology(value: unknown): Omit<TopologyView, "investigationId"> | undefined {
  if (!isRecord(value) || !Array.isArray(value.devices) || !Array.isArray(value.links)) {
    return undefined;
  }
  const devices = value.devices.filter(isDevice);
  const links = value.links.filter(isLink);
  if (devices.length === 0) {
    return undefined;
  }
  return { devices, links };
}

function isDevice(value: unknown): value is TopologyDevice {
  return isRecord(value) && typeof value.device_id === "string";
}

function isLink(value: unknown): value is TopologyLink {
  return isRecord(value) && typeof value.from_device_id === "string" && typeof value.to_device_id === "string";
}

function deviceIdOf(item: Evidence): string | undefined {
  if (item.arguments !== undefined && typeof item.arguments.device_id === "string") {
    return item.arguments.device_id;
  }
  if (isRecord(item.result) && typeof item.result.device_id === "string") {
    return item.result.device_id;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
