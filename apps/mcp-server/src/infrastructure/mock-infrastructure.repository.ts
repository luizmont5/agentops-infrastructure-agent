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

const DEVICES: DeviceStatus[] = [
  { device_id: "router-01", type: "router", status: "online", cpu_usage: 42, memory_usage: 68, uptime_seconds: 864000 },
  { device_id: "switch-01", type: "switch", status: "online", cpu_usage: 18, memory_usage: 41, uptime_seconds: 1209600 },
  { device_id: "switch-02", type: "switch", status: "online", cpu_usage: 22, memory_usage: 39, uptime_seconds: 950400 },
  { device_id: "ap-01", type: "access_point", status: "online", cpu_usage: 15, memory_usage: 33, uptime_seconds: 432000 },
  { device_id: "ap-02", type: "access_point", status: "offline", cpu_usage: 0, memory_usage: 0, uptime_seconds: 0 },
  { device_id: "server-01", type: "server", status: "online", cpu_usage: 55, memory_usage: 72, uptime_seconds: 2592000 },
];

const INTERFACES: InterfaceMetrics[] = [
  { device_id: "router-01", interface_name: "GigabitEthernet0/0", bytes_in: 1200000, bytes_out: 980000, errors: 0, utilization: 35 },
  { device_id: "router-01", interface_name: "GigabitEthernet0/1", bytes_in: 450000, bytes_out: 410000, errors: 3, utilization: 12 },
  { device_id: "switch-01", interface_name: "Gi1/0/1", bytes_in: 800000, bytes_out: 760000, errors: 0, utilization: 28 },
  { device_id: "switch-02", interface_name: "Gi1/0/1", bytes_in: 220000, bytes_out: 210000, errors: 0, utilization: 9 },
  { device_id: "ap-01", interface_name: "wlan0", bytes_in: 90000, bytes_out: 70000, errors: 0, utilization: 18 },
  { device_id: "ap-02", interface_name: "wlan0", bytes_in: 0, bytes_out: 0, errors: 0, utilization: 0 },
  { device_id: "server-01", interface_name: "eth0", bytes_in: 3400000, bytes_out: 2100000, errors: 0, utilization: 44 },
];

const LOGS: DeviceLog[] = [
  { device_id: "router-01", timestamp: "2026-11-26T12:00:00.000Z", level: "info", message: "Interface GigabitEthernet0/0 is up" },
  { device_id: "router-01", timestamp: "2026-11-26T12:05:00.000Z", level: "warning", message: "CRC errors on GigabitEthernet0/1" },
  { device_id: "ap-02", timestamp: "2026-11-26T11:40:00.000Z", level: "error", message: "Access point unreachable" },
];

const ALERTS: ActiveAlert[] = [
  { alert_id: "alert-ap-02-offline", device_id: "ap-02", severity: "critical", message: "Access point ap-02 is offline" },
];

const LINKS: TopologyLink[] = [
  { from_device_id: "router-01", to_device_id: "switch-01" },
  { from_device_id: "switch-01", to_device_id: "switch-02" },
  { from_device_id: "switch-01", to_device_id: "ap-01" },
  { from_device_id: "switch-02", to_device_id: "ap-02" },
  { from_device_id: "switch-01", to_device_id: "server-01" },
];

const ONLINE_RTT_MS = 8;

export class MockInfrastructureRepository implements InfrastructureRepository {
  getDevice(deviceId: string): DeviceStatus | null {
    return DEVICES.find((device) => device.device_id === deviceId) ?? null;
  }

  listDevices(): DeviceStatus[] {
    return DEVICES.map((device) => ({ ...device }));
  }

  getInterface(deviceId: string, interfaceName: string): InterfaceMetrics | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    return INTERFACES.find((entry) => entry.device_id === deviceId && entry.interface_name === interfaceName) ?? null;
  }

  listInterfaces(deviceId: string): InterfaceMetrics[] | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    return INTERFACES.filter((entry) => entry.device_id === deviceId).map((entry) => ({ ...entry }));
  }

  getLogs(deviceId: string): DeviceLog[] | null {
    if (!this.getDevice(deviceId)) {
      return null;
    }
    return LOGS.filter((entry) => entry.device_id === deviceId).map((entry) => ({ ...entry }));
  }

  getActiveAlerts(deviceId?: string): ActiveAlert[] | null {
    if (deviceId !== undefined && !this.getDevice(deviceId)) {
      return null;
    }
    return ALERTS.filter((entry) => deviceId === undefined || entry.device_id === deviceId).map((entry) => ({ ...entry }));
  }

  getTopology(): NetworkTopology {
    return {
      devices: this.listDevices(),
      links: LINKS.map((link) => ({ ...link })),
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
    return { device_id: deviceId, reachable: true, rtt_ms: ONLINE_RTT_MS };
  }
}
