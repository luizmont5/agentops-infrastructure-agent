import { describe, expect, it } from "vitest";

import { collectDiagnosticIssues } from "../tools/diagnostic.tools.js";
import type { InfrastructureRepository, InterfaceMetrics } from "./infrastructure.repository.js";
import { createRepositoryFromEnv } from "./create-repository.js";
import { SimulatedInfrastructureRepository } from "./simulated-infrastructure.repository.js";
import { assertSnapshotInvariants } from "./simulator/invariants.js";
import { getScenario, SCENARIO_IDS } from "./simulator/scenarios.js";

const PACKET_LOSS_SCENARIOS = new Set(["intermittent-connectivity", "multiple-incidents"]);

describe("SimulatedInfrastructureRepository", () => {
  it("mantém status, métricas, topologia, logs e alertas em cada cenário", () => {
    for (const scenarioId of SCENARIO_IDS) {
      const repository = new SimulatedInfrastructureRepository(scenarioId);
      const devices = repository.listDevices();
      expect(devices.map((device) => device.device_id)).toEqual([
        "router-01",
        "switch-01",
        "switch-02",
        "ap-01",
        "ap-02",
        "server-01",
      ]);
      for (const device of devices) {
        expect(device.name.trim()).not.toBe("");
        expect(device.ip_address).toMatch(/^10\.10\.0\.\d+$/);
        expect(device.vendor).not.toBe("");
        expect(device.model).not.toBe("");
        expect(device.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        const interfaces = repository.listInterfaces(device.device_id);
        expect(interfaces?.length).toBeGreaterThan(0);
        for (const entry of interfaces ?? []) {
          expect(entry.speed_mbps).toBeGreaterThan(0);
          expect(entry.utilization).toBeGreaterThanOrEqual(0);
          expect(entry.utilization).toBeLessThanOrEqual(100);
          expect(entry.packet_loss_percent).toBeGreaterThanOrEqual(0);
          expect(entry.packet_loss_percent).toBeLessThanOrEqual(100);
        }
        const logs = repository.getLogs(device.device_id);
        expect(logs).not.toBeNull();
        for (const log of logs ?? []) {
          expect(log.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
          expect(log.device_id).toBe(device.device_id);
          expect(log.message.trim()).not.toBe("");
        }
      }
      const alerts = repository.getActiveAlerts();
      expect(alerts).not.toBeNull();
      for (const alert of alerts ?? []) {
        expect(devices.some((device) => device.device_id === alert.device_id)).toBe(true);
        expect(alert.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(alert.message.trim()).not.toBe("");
      }
      for (const link of repository.getTopology().links) {
        expect(repository.getInterface(link.from_device_id, link.from_interface)).not.toBeNull();
        expect(repository.getInterface(link.to_device_id, link.to_interface)).not.toBeNull();
      }
    }
  });

  it("descreve uma rede saudável sem alerta crítico", () => {
    const repository = new SimulatedInfrastructureRepository("healthy-network");
    expect(repository.listDevices().every((device) => device.status === "online")).toBe(true);
    expect(repository.getActiveAlerts()).toEqual([]);
    expect(repository.getLogs("router-01")?.every((log) => log.level === "info")).toBe(true);
    const device = repository.getDevice("router-01");
    const interfaces = repository.listInterfaces("router-01");
    expect(device).not.toBeNull();
    expect(collectDiagnosticIssues(device!, interfaces ?? [], [])).toEqual([]);
  });

  it("deixa o access point offline sem tráfego e sem resposta ao ping", () => {
    const repository = new SimulatedInfrastructureRepository("device-offline");
    expect(repository.ping("ap-02")).toEqual({ device_id: "ap-02", reachable: false, rtt_ms: null });
    expect(repository.ping("router-01")).toMatchObject({ reachable: true, rtt_ms: 8 });
    const interfaces = repository.listInterfaces("ap-02") ?? [];
    expect(interfaces.length).toBeGreaterThan(0);
    for (const entry of interfaces) {
      expect(entry).toMatchObject({
        status: "down",
        bytes_in: 0,
        bytes_out: 0,
        errors: 0,
        discards: 0,
        packet_loss_percent: 0,
        utilization: 0,
      });
    }
    expect(repository.getDevice("ap-02")).toMatchObject({ status: "offline", cpu_usage: 0, memory_usage: 0, uptime_seconds: 0 });
    expect(repository.getTopology().links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from_device_id: "switch-02", to_device_id: "ap-02", status: "down" }),
      ]),
    );
    expect(repository.getActiveAlerts("ap-02")).toEqual([
      expect.objectContaining({ alert_id: "alert-ap-02-offline", severity: "critical" }),
    ]);
    expect(repository.listDevices().filter((device) => device.status === "offline").map((device) => device.device_id)).toEqual(["ap-02"]);
  });

  it("concentra a perda de pacotes na interface afetada", () => {
    for (const scenarioId of SCENARIO_IDS) {
      const loss = lossyInterfaces(new SimulatedInfrastructureRepository(scenarioId));
      if (PACKET_LOSS_SCENARIOS.has(scenarioId)) {
        expect(loss.map((entry) => `${entry.device_id}/${entry.interface_name}`)).toEqual(["switch-02/Gi1/0/1"]);
        expect(loss[0]).toMatchObject({ packet_loss_percent: 12, errors: 40, discards: 18 });
      } else {
        expect(loss).toEqual([]);
      }
    }
    const intermittent = new SimulatedInfrastructureRepository("intermittent-connectivity");
    expect(intermittent.ping("switch-02")).toMatchObject({ reachable: true });
    expect(intermittent.getActiveAlerts("switch-02")).toEqual([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining("Perda de pacotes") }),
    ]);
  });

  it("eleva utilização e latência só no servidor congestionado", () => {
    const healthy = new SimulatedInfrastructureRepository("healthy-network");
    const congested = new SimulatedInfrastructureRepository("network-congestion");
    expect(hotInterfaces(congested).map((entry) => `${entry.device_id}/${entry.interface_name}`)).toEqual(["server-01/eth0"]);
    expect(hotInterfaces(new SimulatedInfrastructureRepository("multiple-incidents")).map((entry) => `${entry.device_id}/${entry.interface_name}`)).toEqual([
      "server-01/eth0",
    ]);
    expect(congested.ping("server-01")?.rtt_ms).toBeGreaterThan(healthy.ping("server-01")?.rtt_ms ?? 0);
    expect(congested.getDevice("server-01")?.cpu_usage).toBeGreaterThanOrEqual(85);
    const device = congested.getDevice("server-01");
    const interfaces = congested.listInterfaces("server-01") ?? [];
    expect(collectDiagnosticIssues(device!, interfaces, congested.getActiveAlerts("server-01") ?? []).map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["high_utilization", "active_alert"]),
    );
  });

  it("registra falha de DNS com os dispositivos ainda alcançáveis", () => {
    const repository = new SimulatedInfrastructureRepository("dns-failure");
    expect(repository.listDevices().every((device) => device.status === "online")).toBe(true);
    expect(repository.ping("server-01")).toEqual({ device_id: "server-01", reachable: true, rtt_ms: 8 });
    expect(repository.getLogs("server-01")).toEqual(
      expect.arrayContaining([expect.objectContaining({ level: "error", message: expect.stringContaining("resolução DNS") })]),
    );
    expect(repository.getActiveAlerts("server-01")).toEqual([
      expect.objectContaining({ alert_id: "alert-dns-failure", severity: "critical" }),
    ]);
  });

  it("junta offline, perda e congestionamento no mesmo snapshot", () => {
    const repository = new SimulatedInfrastructureRepository("multiple-incidents");
    expect(repository.getDevice("ap-02")?.status).toBe("offline");
    expect(repository.ping("ap-02")?.reachable).toBe(false);
    expect(lossyInterfaces(repository).map((entry) => entry.interface_name)).toEqual(["Gi1/0/1"]);
    expect(hotInterfaces(repository).map((entry) => entry.device_id)).toEqual(["server-01"]);
    expect(repository.getActiveAlerts()?.map((alert) => alert.alert_id).sort()).toEqual([
      "alert-ap-02-offline",
      "alert-server-01-congestion",
      "alert-switch-02-loss",
    ]);
  });

  it("repete o mesmo cenário com o mesmo conteúdo", () => {
    for (const scenarioId of SCENARIO_IDS) {
      const left = new SimulatedInfrastructureRepository(scenarioId);
      const right = new SimulatedInfrastructureRepository(scenarioId);
      expect(observe(left)).toEqual(observe(right));
      expect(getScenario(scenarioId)).toEqual(getScenario(scenarioId));
    }
  });

  it("recusa cenário desconhecido", () => {
    expect(() => new SimulatedInfrastructureRepository("latencia-aleatoria")).toThrow(/INFRA_SCENARIO inválido/);
    expect(getScenario("latencia-aleatoria")).toBeUndefined();
  });

  it("recusa snapshot incoerente", () => {
    const snapshot = getScenario("healthy-network");
    expect(snapshot).toBeDefined();
    const broken = structuredClone(snapshot!);
    const accessPoint = broken.devices.find((device) => device.device_id === "ap-02");
    accessPoint!.status = "offline";
    expect(() => assertSnapshotInvariants(broken)).toThrow(/Snapshot incoerente/);
  });

  it("seleciona mock ou simulador pela configuração", () => {
    expect(createRepositoryFromEnv({}).getDevice("router-01")).toMatchObject({ cpu_usage: 42, vendor: "Simulated" });
    expect(createRepositoryFromEnv({ INFRA_SOURCE: "simulator" }).listDevices().every((device) => device.status === "online")).toBe(true);
    expect(createRepositoryFromEnv({ INFRA_SOURCE: "simulator", INFRA_SCENARIO: "device-offline" }).getDevice("ap-02")?.status).toBe("offline");
    expect(() => createRepositoryFromEnv({ INFRA_SOURCE: "snmp" })).toThrow(/INFRA_SOURCE inválido/);
    expect(() => createRepositoryFromEnv({ INFRA_SOURCE: "simulator", INFRA_SCENARIO: "ausente" })).toThrow(/INFRA_SCENARIO inválido/);
  });
});

function lossyInterfaces(repository: InfrastructureRepository): InterfaceMetrics[] {
  return allInterfaces(repository).filter((entry) => entry.packet_loss_percent > 0);
}

function hotInterfaces(repository: InfrastructureRepository): InterfaceMetrics[] {
  return allInterfaces(repository).filter((entry) => entry.utilization >= 85);
}

function allInterfaces(repository: InfrastructureRepository): InterfaceMetrics[] {
  return repository.listDevices().flatMap((device) => repository.listInterfaces(device.device_id) ?? []);
}

function observe(repository: InfrastructureRepository) {
  const devices = repository.listDevices();
  return {
    devices,
    interfaces: devices.map((device) => repository.listInterfaces(device.device_id)),
    logs: devices.map((device) => repository.getLogs(device.device_id)),
    alerts: repository.getActiveAlerts(),
    topology: repository.getTopology(),
    pings: devices.map((device) => repository.ping(device.device_id)),
  };
}
