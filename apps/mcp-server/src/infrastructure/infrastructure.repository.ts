export type DeviceType = "router" | "switch" | "access_point" | "server";

export type DeviceState = "online" | "offline";

export type InterfaceState = "up" | "down";

export type LinkState = "up" | "down";

export interface DeviceStatus {
  device_id: string;
  name: string;
  type: DeviceType;
  status: DeviceState;
  ip_address: string;
  vendor: string;
  model: string;
  cpu_usage: number;
  memory_usage: number;
  uptime_seconds: number;
  updated_at: string;
}

export interface InterfaceMetrics {
  device_id: string;
  interface_id: string;
  interface_name: string;
  status: InterfaceState;
  speed_mbps: number;
  bytes_in: number;
  bytes_out: number;
  errors: number;
  discards: number;
  packet_loss_percent: number;
  utilization: number;
}

export interface DeviceLog {
  device_id: string;
  timestamp: string;
  level: "info" | "warning" | "error";
  message: string;
}

export interface ActiveAlert {
  alert_id: string;
  device_id: string;
  severity: "warning" | "critical";
  message: string;
  timestamp: string;
}

export interface TopologyLink {
  from_device_id: string;
  to_device_id: string;
  from_interface: string;
  to_interface: string;
  status: LinkState;
}

export interface NetworkTopology {
  devices: DeviceStatus[];
  links: TopologyLink[];
}

export interface PingResult {
  device_id: string;
  reachable: boolean;
  rtt_ms: number | null;
}

export interface InfrastructureRepository {
  getDevice(deviceId: string): DeviceStatus | null;
  listDevices(): DeviceStatus[];
  getInterface(deviceId: string, interfaceName: string): InterfaceMetrics | null;
  listInterfaces(deviceId: string): InterfaceMetrics[] | null;
  getLogs(deviceId: string): DeviceLog[] | null;
  getActiveAlerts(deviceId?: string): ActiveAlert[] | null;
  getTopology(): NetworkTopology;
  ping(deviceId: string): PingResult | null;
}
