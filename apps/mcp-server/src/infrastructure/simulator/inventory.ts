import type { InfrastructureSnapshot } from "../in-memory-infrastructure.repository.js";
import { DEFAULT_ONLINE_RTT_MS } from "../in-memory-infrastructure.repository.js";
import type { DeviceStatus, DeviceType, InterfaceMetrics, TopologyLink } from "../infrastructure.repository.js";

export const SIMULATOR_UPDATED_AT = "2026-11-30T12:00:00.000Z";

interface DeviceSeed {
  device_id: string;
  name: string;
  type: DeviceType;
  ip_address: string;
  vendor: string;
  model: string;
  cpu_usage: number;
  memory_usage: number;
  uptime_seconds: number;
}

const DEVICE_SEEDS: DeviceSeed[] = [
  { device_id: "router-01", name: "Core Router", type: "router", ip_address: "10.10.0.1", vendor: "Cisco", model: "ISR 1100", cpu_usage: 28, memory_usage: 48, uptime_seconds: 864000 },
  { device_id: "switch-01", name: "Access Switch", type: "switch", ip_address: "10.10.0.2", vendor: "Cisco", model: "C9300", cpu_usage: 14, memory_usage: 32, uptime_seconds: 1209600 },
  { device_id: "switch-02", name: "Floor Switch", type: "switch", ip_address: "10.10.0.3", vendor: "Cisco", model: "C9200", cpu_usage: 16, memory_usage: 30, uptime_seconds: 950400 },
  { device_id: "ap-01", name: "Access Point 01", type: "access_point", ip_address: "10.10.0.11", vendor: "Cisco", model: "C9120", cpu_usage: 11, memory_usage: 27, uptime_seconds: 432000 },
  { device_id: "ap-02", name: "Access Point 02", type: "access_point", ip_address: "10.10.0.12", vendor: "Cisco", model: "C9120", cpu_usage: 13, memory_usage: 29, uptime_seconds: 400000 },
  { device_id: "server-01", name: "DNS Server", type: "server", ip_address: "10.10.0.21", vendor: "Dell", model: "PowerEdge R650", cpu_usage: 36, memory_usage: 54, uptime_seconds: 2592000 },
];

export function baselineSnapshot(): InfrastructureSnapshot {
  const devices: DeviceStatus[] = DEVICE_SEEDS.map((seed) => ({
    ...seed,
    status: "online",
    updated_at: SIMULATOR_UPDATED_AT,
  }));
  const interfaces: InterfaceMetrics[] = [
    iface("router-01", "GigabitEthernet0/0", 800000, 700000, 22),
    iface("router-01", "GigabitEthernet0/1", 120000, 100000, 8),
    iface("switch-01", "Gi1/0/1", 760000, 690000, 20),
    iface("switch-01", "Gi1/0/2", 410000, 390000, 16),
    iface("switch-01", "Gi1/0/3", 180000, 150000, 11),
    iface("switch-01", "Gi1/0/4", 640000, 580000, 24),
    iface("switch-02", "Gi1/0/1", 390000, 360000, 15),
    iface("switch-02", "Gi1/0/2", 140000, 120000, 9),
    iface("ap-01", "eth0", 170000, 140000, 11),
    iface("ap-01", "wlan0", 90000, 70000, 14),
    iface("ap-02", "eth0", 110000, 90000, 8),
    iface("ap-02", "wlan0", 80000, 60000, 12),
    iface("server-01", "eth0", 2100000, 1600000, 31),
  ];
  const links: TopologyLink[] = [
    link("router-01", "GigabitEthernet0/0", "switch-01", "Gi1/0/1"),
    link("switch-01", "Gi1/0/2", "switch-02", "Gi1/0/1"),
    link("switch-01", "Gi1/0/3", "ap-01", "eth0"),
    link("switch-02", "Gi1/0/2", "ap-02", "eth0"),
    link("switch-01", "Gi1/0/4", "server-01", "eth0"),
  ];
  const pingRttMs: Record<string, number> = {};
  for (const device of devices) {
    pingRttMs[device.device_id] = DEFAULT_ONLINE_RTT_MS;
  }
  return {
    devices,
    interfaces,
    links,
    pingRttMs,
    alerts: [],
    logs: devices.map((device, index) => ({
      device_id: device.device_id,
      timestamp: `2026-11-30T11:${String(index).padStart(2, "0")}:00.000Z`,
      level: "info",
      message: `${device.name} operacional`,
    })),
  };
}

function iface(deviceId: string, interfaceName: string, bytesIn: number, bytesOut: number, utilization: number): InterfaceMetrics {
  return {
    device_id: deviceId,
    interface_id: `if-${deviceId}-${interfaceName.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}`,
    interface_name: interfaceName,
    status: "up",
    speed_mbps: interfaceName.startsWith("wlan") ? 300 : 1000,
    bytes_in: bytesIn,
    bytes_out: bytesOut,
    errors: 0,
    discards: 0,
    packet_loss_percent: 0,
    utilization,
  };
}

function link(fromDeviceId: string, fromInterface: string, toDeviceId: string, toInterface: string): TopologyLink {
  return {
    from_device_id: fromDeviceId,
    to_device_id: toDeviceId,
    from_interface: fromInterface,
    to_interface: toInterface,
    status: "up",
  };
}
