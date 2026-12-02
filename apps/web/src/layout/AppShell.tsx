import { Activity, Bot, LayoutDashboard, Menu, PanelLeft, Search, Server, Settings, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";

import { useHealth } from "../state/app-state.js";

const NAV = [
  { to: "/", label: "Visão geral", icon: LayoutDashboard },
  { to: "/investigations", label: "Investigações", icon: Search },
  { to: "/infrastructure", label: "Infraestrutura", icon: Server },
  { to: "/agents", label: "Agentes de IA", icon: Bot },
  { to: "/tools", label: "Ferramentas MCP", icon: Wrench },
  { to: "/settings", label: "Configurações", icon: Settings },
];

const TITLES: Record<string, string> = {
  "/": "Visão geral",
  "/investigations": "Investigações",
  "/infrastructure": "Infraestrutura",
  "/agents": "Agentes de IA",
  "/tools": "Ferramentas MCP",
  "/settings": "Configurações",
};

export function AppShell() {
  const health = useHealth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const title = TITLES[location.pathname] ?? "AgentOps";

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="shell" data-collapsed={collapsed ? "true" : "false"} data-mobile={mobileOpen ? "open" : "closed"}>
      <button className="backdrop" type="button" aria-label="Fechar navegação" onClick={() => setMobileOpen(false)} />
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">AO</div>
          <div className="brand-copy">
            <strong>AgentOps</strong>
            <span>Infrastructure intelligence</span>
          </div>
        </div>
        <nav className="nav" aria-label="Principal">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} end={item.to === "/"} title={item.label}>
                <Icon size={18} aria-hidden="true" />
                <span className="nav-label">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <div className="status-row">
            <i className={`dot ${health.api === "up" ? "ok" : "danger"}`} />
            <span className="status-copy">API {health.api === "up" ? "no ar" : "indisponível"}</span>
          </div>
          <div className="status-row">
            <i className={`dot ${health.mcp === "up" ? "ok" : health.mcp === "down" ? "warn" : "danger"}`} />
            <span className="status-copy">MCP {health.mcp === "unknown" ? "desconhecido" : health.mcp}</span>
          </div>
          <button className="text-button collapse-desktop" type="button" onClick={() => setCollapsed((value) => !value)}>
            <PanelLeft size={16} aria-hidden="true" />
            <span>{collapsed ? "Expandir" : "Recolher"}</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            <button className="icon-button menu-button" type="button" aria-label="Abrir navegação" onClick={() => setMobileOpen(true)}>
              <Menu size={18} />
            </button>
            <div className="crumb">AgentOps / {title}</div>
            <h1>{title}</h1>
          </div>
          <div className="top-status" aria-live="polite">
            <span className={`badge ${health.api === "up" ? "ok" : "danger"}`}>
              <Activity size={14} aria-hidden="true" />
              API {health.api === "up" ? "saudável" : "fora"}
            </span>
            <span className={`badge ${health.mcp === "up" ? "ok" : "warn"}`}>MCP {health.mcp}</span>
          </div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
