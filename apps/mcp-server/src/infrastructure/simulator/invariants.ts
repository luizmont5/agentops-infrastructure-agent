import type { InfrastructureSnapshot } from "../in-memory-infrastructure.repository.js";
import type { DeviceStatus, InterfaceMetrics, TopologyLink } from "../infrastructure.repository.js";

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function assertSnapshotInvariants(snapshot: InfrastructureSnapshot): void {
  const errors = collectInvariantErrors(snapshot);
  if (errors.length > 0) {
    throw new Error(`Snapshot incoerente: ${errors.join("; ")}`);
  }
}

function collectInvariantErrors(snapshot: InfrastructureSnapshot): string[] {
  const errors: string[] = [];
  const devices = new Map<string, DeviceStatus>();
  for (const device of snapshot.devices) {
    if (devices.has(device.device_id)) {
      errors.push(`dispositivo duplicado ${device.device_id}`);
      continue;
    }
    devices.set(device.device_id, device);
    errors.push(...deviceErrors(device));
  }

  const interfaceIds = new Set<string>();
  const interfaceNames = new Set<string>();
  for (const entry of snapshot.interfaces) {
    if (!devices.has(entry.device_id)) {
      errors.push(`interface ${entry.interface_name} referencia dispositivo ausente ${entry.device_id}`);
    }
    if (interfaceIds.has(entry.interface_id)) {
      errors.push(`interface_id duplicado ${entry.interface_id}`);
    }
    interfaceIds.add(entry.interface_id);
    const nameKey = `${entry.device_id}:${entry.interface_name}`;
    if (interfaceNames.has(nameKey)) {
      errors.push(`interface duplicada ${nameKey}`);
    }
    interfaceNames.add(nameKey);
    errors.push(...interfaceErrors(entry, devices.get(entry.device_id)));
  }

  for (const device of snapshot.devices) {
    if (!snapshot.interfaces.some((entry) => entry.device_id === device.device_id)) {
      errors.push(`dispositivo ${device.device_id} sem interfaces`);
    }
  }

  const alertIds = new Set<string>();
  for (const alert of snapshot.alerts) {
    if (!devices.has(alert.device_id)) {
      errors.push(`alerta ${alert.alert_id} referencia dispositivo ausente ${alert.device_id}`);
    }
    if (alertIds.has(alert.alert_id)) {
      errors.push(`alerta duplicado ${alert.alert_id}`);
    }
    alertIds.add(alert.alert_id);
    if (alert.message.trim() === "") {
      errors.push(`alerta ${alert.alert_id} sem mensagem`);
    }
    if (!isTimestamp(alert.timestamp)) {
      errors.push(`alerta ${alert.alert_id} com timestamp inválido`);
    }
  }

  for (const log of snapshot.logs) {
    if (!devices.has(log.device_id)) {
      errors.push(`log referencia dispositivo ausente ${log.device_id}`);
    }
    if (log.message.trim() === "") {
      errors.push(`log de ${log.device_id} sem mensagem`);
    }
    if (!isTimestamp(log.timestamp)) {
      errors.push(`log de ${log.device_id} com timestamp inválido`);
    }
  }

  for (const link of snapshot.links) {
    errors.push(...linkErrors(link, snapshot, devices));
  }

  for (const [deviceId, rtt] of Object.entries(snapshot.pingRttMs)) {
    const device = devices.get(deviceId);
    if (device === undefined) {
      errors.push(`RTT referencia dispositivo ausente ${deviceId}`);
    } else if (device.status === "offline") {
      errors.push(`RTT definido para dispositivo offline ${deviceId}`);
    }
    if (!Number.isInteger(rtt) || rtt <= 0) {
      errors.push(`RTT inválido para ${deviceId}`);
    }
  }

  for (const device of snapshot.devices) {
    if (device.status === "online" && snapshot.pingRttMs[device.device_id] === undefined) {
      errors.push(`dispositivo online ${device.device_id} sem RTT`);
    }
  }

  return errors;
}

function deviceErrors(device: DeviceStatus): string[] {
  const errors: string[] = [];
  if (device.name.trim() === "" || device.ip_address.trim() === "" || device.vendor.trim() === "" || device.model.trim() === "") {
    errors.push(`identidade incompleta em ${device.device_id}`);
  }
  if (!isTimestamp(device.updated_at)) {
    errors.push(`updated_at inválido em ${device.device_id}`);
  }
  if (!isPercent(device.cpu_usage) || !isPercent(device.memory_usage) || !isWhole(device.uptime_seconds)) {
    errors.push(`métricas de dispositivo inválidas em ${device.device_id}`);
  }
  if (device.status === "offline" && (device.cpu_usage !== 0 || device.memory_usage !== 0 || device.uptime_seconds !== 0)) {
    errors.push(`dispositivo offline ${device.device_id} com atividade`);
  }
  if (device.status === "online" && device.uptime_seconds <= 0) {
    errors.push(`dispositivo online ${device.device_id} sem uptime`);
  }
  return errors;
}

function interfaceErrors(entry: InterfaceMetrics, device: DeviceStatus | undefined): string[] {
  const errors: string[] = [];
  const label = `${entry.device_id}/${entry.interface_name}`;
  if (!isWhole(entry.speed_mbps) || entry.speed_mbps <= 0) {
    errors.push(`velocidade inválida em ${label}`);
  }
  if (
    !isWhole(entry.bytes_in) ||
    !isWhole(entry.bytes_out) ||
    !isWhole(entry.errors) ||
    !isWhole(entry.discards) ||
    !isPercent(entry.packet_loss_percent) ||
    !isPercent(entry.utilization)
  ) {
    errors.push(`contadores inválidos em ${label}`);
  }
  const idle =
    entry.bytes_in === 0 &&
    entry.bytes_out === 0 &&
    entry.errors === 0 &&
    entry.discards === 0 &&
    entry.packet_loss_percent === 0 &&
    entry.utilization === 0;
  if (entry.status === "down" && !idle) {
    errors.push(`interface down ${label} com tráfego`);
  }
  if (device?.status === "offline") {
    if (entry.status !== "down" || !idle) {
      errors.push(`interface de dispositivo offline ${label} com atividade`);
    }
  }
  return errors;
}

function linkErrors(
  link: TopologyLink,
  snapshot: InfrastructureSnapshot,
  devices: Map<string, DeviceStatus>,
): string[] {
  const errors: string[] = [];
  const label = `${link.from_device_id}:${link.from_interface}->${link.to_device_id}:${link.to_interface}`;
  const fromDevice = devices.get(link.from_device_id);
  const toDevice = devices.get(link.to_device_id);
  if (fromDevice === undefined || toDevice === undefined) {
    errors.push(`enlace ${label} referencia dispositivo ausente`);
    return errors;
  }
  const fromInterface = findInterface(snapshot, link.from_device_id, link.from_interface);
  const toInterface = findInterface(snapshot, link.to_device_id, link.to_interface);
  if (fromInterface === undefined || toInterface === undefined) {
    errors.push(`enlace ${label} referencia interface ausente`);
    return errors;
  }
  const endpointDown = fromDevice.status === "offline" || toDevice.status === "offline" || fromInterface.status === "down" || toInterface.status === "down";
  if (endpointDown && link.status !== "down") {
    errors.push(`enlace ${label} deveria estar down`);
  }
  if (!endpointDown && link.status !== "up") {
    errors.push(`enlace ${label} deveria estar up`);
  }
  return errors;
}

function findInterface(snapshot: InfrastructureSnapshot, deviceId: string, interfaceName: string): InterfaceMetrics | undefined {
  return snapshot.interfaces.find((entry) => entry.device_id === deviceId && entry.interface_name === interfaceName);
}

function isPercent(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function isWhole(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function isTimestamp(value: string): boolean {
  return ISO_TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));
}
