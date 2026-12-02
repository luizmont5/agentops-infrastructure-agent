import type {
  ActiveAlert,
  DeviceLog,
  DeviceStatus,
  InfrastructureRepository,
  InterfaceMetrics,
  NetworkTopology,
  PingResult,
  TopologyLink,
} from "./infrastructure.repository.js";
import { assertSnapshotInvariants } from "./simulator/invariants.js";

export const DEFAULT_ONLINE_RTT_MS = 8;

export interface InfrastructureSnapshot {
  devices: DeviceStatus[];
  interfaces: InterfaceMetrics[];
  logs: DeviceLog[];
  alerts: ActiveAlert[];
  links: TopologyLink[];
  pingRttMs: Record<string, number>;
}

export class InMemoryInfrastructureRepository implements InfrastructureRepository {
  constructor(private readonly snapshot: InfrastructureSnapshot) {
    assertSnapshotInvariants(snapshot);
  }

  getDevice(deviceId: string): DeviceStatus | null {
    const device = this.snapshot.devices.find((entry) => entry.device_id === deviceId);
    return device === undefined ? null : { ...device };
  }

  listDevices(): DeviceStatus[] {
    return this.snapshot.devices.map((device) => ({ ...device }));
  }

  getInterface(deviceId: string, interfaceName: string): InterfaceMetrics | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    const metrics = this.snapshot.interfaces.find(
      (entry) => entry.device_id === deviceId && entry.interface_name === interfaceName,
    );
    return metrics === undefined ? null : { ...metrics };
  }

  listInterfaces(deviceId: string): InterfaceMetrics[] | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    return this.snapshot.interfaces.filter((entry) => entry.device_id === deviceId).map((entry) => ({ ...entry }));
  }

  getLogs(deviceId: string): DeviceLog[] | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    return this.snapshot.logs.filter((entry) => entry.device_id === deviceId).map((entry) => ({ ...entry }));
  }

  getActiveAlerts(deviceId?: string): ActiveAlert[] | null {
    if (deviceId !== undefined && !this.getDevice(deviceId)) {
      return null;
    }
    return this.snapshot.alerts
      .filter((entry) => deviceId === undefined || entry.device_id === deviceId)
      .map((entry) => ({ ...entry }));
  }

  getTopology(): NetworkTopology {
    return {
      devices: this.listDevices(),
      links: this.snapshot.links.map((link) => ({ ...link })),
    };
  }

  ping(deviceId: string): PingResult | null {
    const device = this.getDevice(deviceId);
    if (!device) {
      return null;
    }
    if (device.status === "offline") {
      return { device_id: deviceId, reachable: false, rtt_ms: null };
    }
    return {
      device_id: deviceId,
      reachable: true,
      rtt_ms: this.snapshot.pingRttMs[deviceId] ?? DEFAULT_ONLINE_RTT_MS,
    };
  }
}
