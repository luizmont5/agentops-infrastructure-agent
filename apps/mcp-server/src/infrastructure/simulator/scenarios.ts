import type { InfrastructureSnapshot } from "../in-memory-infrastructure.repository.js";
import type { InterfaceMetrics } from "../infrastructure.repository.js";
import { assertSnapshotInvariants } from "./invariants.js";
import { baselineSnapshot } from "./inventory.js";

export const SCENARIO_IDS = [
  "healthy-network",
  "intermittent-connectivity",
  "device-offline",
  "network-congestion",
  "dns-failure",
  "multiple-incidents",
] as const;

export type ScenarioId = (typeof SCENARIO_IDS)[number];

const CONGESTED_RTT_MS = 48;

export function isScenarioId(value: string): value is ScenarioId {
  return (SCENARIO_IDS as readonly string[]).includes(value);
}

export function getScenario(scenarioId: string): InfrastructureSnapshot | undefined {
  if (!isScenarioId(scenarioId)) {
    return undefined;
  }
  const snapshot = buildScenario(scenarioId);
  assertSnapshotInvariants(snapshot);
  return snapshot;
}

function buildScenario(scenarioId: ScenarioId): InfrastructureSnapshot {
  const snapshot = baselineSnapshot();
  if (scenarioId === "healthy-network") {
    return snapshot;
  }
  if (scenarioId === "intermittent-connectivity") {
    applyPacketLoss(snapshot);
    return snapshot;
  }
  if (scenarioId === "device-offline") {
    applyAccessPointOffline(snapshot);
    return snapshot;
  }
  if (scenarioId === "network-congestion") {
    applyCongestion(snapshot);
    return snapshot;
  }
  if (scenarioId === "dns-failure") {
    applyDnsFailure(snapshot);
    return snapshot;
  }
  applyAccessPointOffline(snapshot);
  applyPacketLoss(snapshot);
  applyCongestion(snapshot);
  return snapshot;
}

function applyPacketLoss(snapshot: InfrastructureSnapshot): void {
  const entry = requireInterface(snapshot, "switch-02", "Gi1/0/1");
  entry.errors = 40;
  entry.discards = 18;
  entry.packet_loss_percent = 12;
  entry.utilization = 37;
  snapshot.logs.push({
    device_id: "switch-02",
    timestamp: "2026-11-30T11:40:00.000Z",
    level: "warning",
    message: "Perda de pacotes e erros em Gi1/0/1",
  });
  snapshot.alerts.push({
    alert_id: "alert-switch-02-loss",
    device_id: "switch-02",
    severity: "warning",
    timestamp: "2026-11-30T11:40:00.000Z",
    message: "Perda de pacotes intermitente em switch-02 Gi1/0/1",
  });
}

function applyAccessPointOffline(snapshot: InfrastructureSnapshot): void {
  setDeviceOffline(snapshot, "ap-02");
  snapshot.logs.push({
    device_id: "ap-02",
    timestamp: "2026-11-30T11:35:00.000Z",
    level: "error",
    message: "Access point ap-02 inalcançável",
  });
  snapshot.alerts.push({
    alert_id: "alert-ap-02-offline",
    device_id: "ap-02",
    severity: "critical",
    timestamp: "2026-11-30T11:35:00.000Z",
    message: "Access point ap-02 está offline",
  });
}

function applyCongestion(snapshot: InfrastructureSnapshot): void {
  const server = requireDevice(snapshot, "server-01");
  server.cpu_usage = 91;
  server.memory_usage = 88;
  const entry = requireInterface(snapshot, "server-01", "eth0");
  entry.bytes_in = 9800000;
  entry.bytes_out = 9400000;
  entry.discards = 20;
  entry.utilization = 96;
  snapshot.pingRttMs["server-01"] = CONGESTED_RTT_MS;
  snapshot.logs.push({
    device_id: "server-01",
    timestamp: "2026-11-30T11:45:00.000Z",
    level: "warning",
    message: "Utilização alta em eth0",
  });
  snapshot.alerts.push({
    alert_id: "alert-server-01-congestion",
    device_id: "server-01",
    severity: "warning",
    timestamp: "2026-11-30T11:45:00.000Z",
    message: "Congestionamento de rede em server-01 eth0",
  });
}

function applyDnsFailure(snapshot: InfrastructureSnapshot): void {
  snapshot.logs.push({
    device_id: "server-01",
    timestamp: "2026-11-30T11:42:00.000Z",
    level: "error",
    message: "Falha de resolução DNS para o cliente 10.10.8.20",
  });
  snapshot.alerts.push({
    alert_id: "alert-dns-failure",
    device_id: "server-01",
    severity: "critical",
    timestamp: "2026-11-30T11:42:00.000Z",
    message: "Falha de resolução DNS no server-01",
  });
}

function setDeviceOffline(snapshot: InfrastructureSnapshot, deviceId: string): void {
  const device = requireDevice(snapshot, deviceId);
  device.status = "offline";
  device.cpu_usage = 0;
  device.memory_usage = 0;
  device.uptime_seconds = 0;
  for (const entry of snapshot.interfaces) {
    if (entry.device_id === deviceId) {
      silence(entry);
    }
  }
  for (const link of snapshot.links) {
    if (link.from_device_id !== deviceId && link.to_device_id !== deviceId) {
      continue;
    }
    link.status = "down";
    silence(requireInterface(snapshot, link.from_device_id, link.from_interface));
    silence(requireInterface(snapshot, link.to_device_id, link.to_interface));
  }
  delete snapshot.pingRttMs[deviceId];
}

function silence(entry: InterfaceMetrics): void {
  entry.status = "down";
  entry.bytes_in = 0;
  entry.bytes_out = 0;
  entry.errors = 0;
  entry.discards = 0;
  entry.packet_loss_percent = 0;
  entry.utilization = 0;
}

function requireDevice(snapshot: InfrastructureSnapshot, deviceId: string) {
  const device = snapshot.devices.find((entry) => entry.device_id === deviceId);
  if (device === undefined) {
    throw new Error(`dispositivo ausente no inventário: ${deviceId}`);
  }
  return device;
}

function requireInterface(snapshot: InfrastructureSnapshot, deviceId: string, interfaceName: string): InterfaceMetrics {
  const entry = snapshot.interfaces.find((item) => item.device_id === deviceId && item.interface_name === interfaceName);
  if (entry === undefined) {
    throw new Error(`interface ausente no inventário: ${deviceId}/${interfaceName}`);
  }
  return entry;
}
