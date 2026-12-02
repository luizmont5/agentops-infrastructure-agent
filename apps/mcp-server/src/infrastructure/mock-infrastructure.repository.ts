import { InMemoryInfrastructureRepository, type InfrastructureSnapshot } from "./in-memory-infrastructure.repository.js";

const UPDATED_AT = "2026-11-26T12:00:00.000Z";

const MOCK_SNAPSHOT: InfrastructureSnapshot = {
  devices: [
    { device_id: "router-01", name: "router-01", type: "router", status: "online", ip_address: "10.0.0.1", vendor: "Simulated", model: "Virtual", cpu_usage: 42, memory_usage: 68, uptime_seconds: 864000, updated_at: UPDATED_AT },
    { device_id: "switch-01", name: "switch-01", type: "switch", status: "online", ip_address: "10.0.0.2", vendor: "Simulated", model: "Virtual", cpu_usage: 18, memory_usage: 41, uptime_seconds: 1209600, updated_at: UPDATED_AT },
    { device_id: "switch-02", name: "switch-02", type: "switch", status: "online", ip_address: "10.0.0.3", vendor: "Simulated", model: "Virtual", cpu_usage: 22, memory_usage: 39, uptime_seconds: 950400, updated_at: UPDATED_AT },
    { device_id: "ap-01", name: "ap-01", type: "access_point", status: "online", ip_address: "10.0.0.4", vendor: "Simulated", model: "Virtual", cpu_usage: 15, memory_usage: 33, uptime_seconds: 432000, updated_at: UPDATED_AT },
    { device_id: "ap-02", name: "ap-02", type: "access_point", status: "offline", ip_address: "10.0.0.5", vendor: "Simulated", model: "Virtual", cpu_usage: 0, memory_usage: 0, uptime_seconds: 0, updated_at: UPDATED_AT },
    { device_id: "server-01", name: "server-01", type: "server", status: "online", ip_address: "10.0.0.6", vendor: "Simulated", model: "Virtual", cpu_usage: 55, memory_usage: 72, uptime_seconds: 2592000, updated_at: UPDATED_AT },
  ],
  interfaces: [
    { device_id: "router-01", interface_id: "if-router-01-ge0-0", interface_name: "GigabitEthernet0/0", status: "up", speed_mbps: 1000, bytes_in: 1200000, bytes_out: 980000, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 35 },
    { device_id: "router-01", interface_id: "if-router-01-ge0-1", interface_name: "GigabitEthernet0/1", status: "up", speed_mbps: 1000, bytes_in: 450000, bytes_out: 410000, errors: 3, discards: 0, packet_loss_percent: 0, utilization: 12 },
    { device_id: "switch-01", interface_id: "if-switch-01-gi1-0-1", interface_name: "Gi1/0/1", status: "up", speed_mbps: 1000, bytes_in: 800000, bytes_out: 760000, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 28 },
    { device_id: "switch-02", interface_id: "if-switch-02-gi1-0-1", interface_name: "Gi1/0/1", status: "up", speed_mbps: 1000, bytes_in: 220000, bytes_out: 210000, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 9 },
    { device_id: "switch-02", interface_id: "if-switch-02-gi1-0-2", interface_name: "Gi1/0/2", status: "down", speed_mbps: 1000, bytes_in: 0, bytes_out: 0, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 0 },
    { device_id: "ap-01", interface_id: "if-ap-01-wlan0", interface_name: "wlan0", status: "up", speed_mbps: 300, bytes_in: 90000, bytes_out: 70000, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 18 },
    { device_id: "ap-02", interface_id: "if-ap-02-wlan0", interface_name: "wlan0", status: "down", speed_mbps: 300, bytes_in: 0, bytes_out: 0, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 0 },
    { device_id: "server-01", interface_id: "if-server-01-eth0", interface_name: "eth0", status: "up", speed_mbps: 1000, bytes_in: 3400000, bytes_out: 2100000, errors: 0, discards: 0, packet_loss_percent: 0, utilization: 44 },
  ],
  logs: [
    { device_id: "router-01", timestamp: "2026-11-26T12:00:00.000Z", level: "info", message: "Interface GigabitEthernet0/0 is up" },
    { device_id: "router-01", timestamp: "2026-11-26T12:05:00.000Z", level: "warning", message: "CRC errors on GigabitEthernet0/1" },
    { device_id: "ap-02", timestamp: "2026-11-26T11:40:00.000Z", level: "error", message: "Access point unreachable" },
  ],
  alerts: [
    { alert_id: "alert-ap-02-offline", device_id: "ap-02", severity: "critical", message: "Access point ap-02 is offline", timestamp: "2026-11-26T11:40:00.000Z" },
  ],
  links: [
    { from_device_id: "router-01", to_device_id: "switch-01", from_interface: "GigabitEthernet0/0", to_interface: "Gi1/0/1", status: "up" },
    { from_device_id: "switch-01", to_device_id: "switch-02", from_interface: "Gi1/0/1", to_interface: "Gi1/0/1", status: "up" },
    { from_device_id: "switch-01", to_device_id: "ap-01", from_interface: "Gi1/0/1", to_interface: "wlan0", status: "up" },
    { from_device_id: "switch-02", to_device_id: "ap-02", from_interface: "Gi1/0/2", to_interface: "wlan0", status: "down" },
    { from_device_id: "switch-01", to_device_id: "server-01", from_interface: "Gi1/0/1", to_interface: "eth0", status: "up" },
  ],
  pingRttMs: {
    "router-01": 8,
    "switch-01": 8,
    "switch-02": 8,
    "ap-01": 8,
    "server-01": 8,
  },
};

export class MockInfrastructureRepository extends InMemoryInfrastructureRepository {
  constructor() {
    super(MOCK_SNAPSHOT);
  }
}
