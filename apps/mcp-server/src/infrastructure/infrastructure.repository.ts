export type DeviceType = "router" | "switch" | "access_point" | "server";

export type DeviceState = "online" | "offline";

export interface DeviceStatus {
  device_id: string;
  type: DeviceType;
  status: DeviceState;
  cpu_usage: number;
  memory_usage: number;
  uptime_seconds: number;
}

export interface InterfaceMetrics {
  device_id: string;
  interface_name: string;
  bytes_in: number;
  bytes_out: number;
  errors: number;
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
}

export interface TopologyLink {
  from_device_id: string;
  to_device_id: string;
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
