import { useState } from "react";

import { deviceEvidence, latestTopology, type TopologyDevice } from "../evidence.js";
import { pretty } from "../format.js";
import { useSession } from "../state/app-state.js";

export function InfrastructurePage() {
  const session = useSession();
  const topology = latestTopology(session.records, session.selectedId);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const activeId = selected ?? topology?.devices[0]?.device_id;
  const device = topology?.devices.find((item) => item.device_id === activeId);
  const related = device === undefined ? [] : deviceEvidence(session.records, device.device_id);

  return (
    <>
      <p className="page-intro">A topologia só aparece se alguma investigação desta aba tiver recebido a ferramenta get_network_topology. A API não publica o inventário ao vivo nem permite trocar o cenário.</p>
      {topology === undefined || device === undefined ? (
        <section className="panel">
          <h2>Sem topologia nesta sessão</h2>
          <p className="muted">Peça uma investigação que consulte a rede. Quando a evidência trouxer devices e links, o mapa usa só esses dados.</p>
        </section>
      ) : (
        <div className="split">
          <section className="panel">
            <h2>Topologia observada</h2>
            <p className="muted">Fonte: investigação {topology.investigationId}</p>
            <TopologyMap devices={topology.devices} links={topology.links} activeId={device.device_id} onSelect={setSelected} />
          </section>
          <section className="panel">
            <h2>{String(device.name ?? device.device_id)}</h2>
            <dl>
              {Object.entries(device).map(([key, value]) => (
                <div key={key}>
                  <dt className="kicker">{key}</dt>
                  <dd>{typeof value === "object" ? pretty(value) : String(value)}</dd>
                </div>
              ))}
            </dl>
            <h3>Evidência deste dispositivo</h3>
            {related.length === 0 ? <p className="muted">Nenhum outro resultado desta sessão cita este device_id.</p> : related.map((item, index) => (
              <details key={`${item.toolName ?? "evidence"}-${index}`} open>
                <summary>{item.toolName ?? "evidência"} · {item.status ?? "sem status"}</summary>
                <pre>{pretty(item.result ?? item.description)}</pre>
              </details>
            ))}
          </section>
        </div>
      )}
    </>
  );
}

function TopologyMap({
  devices,
  links,
  activeId,
  onSelect,
}: {
  devices: TopologyDevice[];
  links: Array<{ from_device_id: string; to_device_id: string; status?: string }>;
  activeId: string;
  onSelect: (id: string) => void;
}) {
  const positions = place(devices);
  return (
    <svg className="topology" viewBox="0 0 760 420" role="img" aria-label="Topologia observada">
      {links.map((link, index) => {
        const from = positions.get(link.from_device_id);
        const to = positions.get(link.to_device_id);
        if (from === undefined || to === undefined) {
          return null;
        }
        return <line key={`${link.from_device_id}-${link.to_device_id}-${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={link.status === "down" ? "#e15d5d" : "#6d7c92"} strokeWidth="2" />;
      })}
      {devices.map((device) => {
        const point = positions.get(device.device_id);
        if (point === undefined) {
          return null;
        }
        const offline = device.status === "offline";
        const selectedNode = device.device_id === activeId;
        return (
          <g key={device.device_id} onClick={() => onSelect(device.device_id)} style={{ cursor: "pointer" }}>
            <circle cx={point.x} cy={point.y} r={selectedNode ? 26 : 22} fill={offline ? "#e15d5d" : "#3dbe7a"} opacity="0.9" />
            <text x={point.x} y={point.y + 40} textAnchor="middle">{device.device_id}</text>
          </g>
        );
      })}
    </svg>
  );
}

function place(devices: TopologyDevice[]): Map<string, { x: number; y: number }> {
  const order = ["router", "switch", "access_point", "server"];
  const groups = new Map<string, TopologyDevice[]>();
  for (const device of devices) {
    const type = typeof device.type === "string" ? device.type : "other";
    groups.set(type, [...(groups.get(type) ?? []), device]);
  }
  const types = [...groups.keys()].sort((left, right) => rank(order, left) - rank(order, right));
  const positions = new Map<string, { x: number; y: number }>();
  types.forEach((type, row) => {
    const items = groups.get(type) ?? [];
    items.forEach((device, column) => {
      const x = ((column + 1) / (items.length + 1)) * 760;
      positions.set(device.device_id, { x, y: 70 + row * 90 });
    });
  });
  return positions;
}

function rank(order: string[], type: string): number {
  const index = order.indexOf(type);
  return index === -1 ? order.length : index;
}
