import { describe, expect, it } from "vitest";

import { deviceIdSchema } from "../tools/schemas.js";
import { MockInfrastructureRepository } from "./mock-infrastructure.repository.js";

describe("MockInfrastructureRepository", () => {
  const repository = new MockInfrastructureRepository();

  it("devolve os seis dispositivos e as conexões fixas", () => {
    const topology = repository.getTopology();
    expect(topology.devices.map((device) => device.device_id)).toEqual([
      "router-01",
      "switch-01",
      "switch-02",
      "ap-01",
      "ap-02",
      "server-01",
    ]);
    expect(topology.links).toEqual([
      { from_device_id: "router-01", to_device_id: "switch-01", from_interface: "GigabitEthernet0/0", to_interface: "Gi1/0/1", status: "up" },
      { from_device_id: "switch-01", to_device_id: "switch-02", from_interface: "Gi1/0/1", to_interface: "Gi1/0/1", status: "up" },
      { from_device_id: "switch-01", to_device_id: "ap-01", from_interface: "Gi1/0/1", to_interface: "wlan0", status: "up" },
      { from_device_id: "switch-02", to_device_id: "ap-02", from_interface: "Gi1/0/2", to_interface: "wlan0", status: "down" },
      { from_device_id: "switch-01", to_device_id: "server-01", from_interface: "Gi1/0/1", to_interface: "eth0", status: "up" },
    ]);
  });

  it("rejeita device_id vazio no schema", () => {
    expect(deviceIdSchema.safeParse({ device_id: "" }).success).toBe(false);
  });
});
