import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { createClient, DEFAULT_API_BASE, type AgentOpsClient } from "../api/client.js";
import { readRecords, writeRecords, type SessionRecord } from "../session/store.js";

type ThemeName = "dark" | "light";

interface SettingsValue {
  baseUrl: string;
  theme: ThemeName;
  setBaseUrl: (value: string) => void;
  setTheme: (value: ThemeName) => void;
  client: AgentOpsClient;
}

interface HealthValue {
  api: "up" | "down";
  mcp: "up" | "down" | "unknown";
  ready: boolean;
}

interface SessionValue {
  records: SessionRecord[];
  selectedId: string | undefined;
  select: (id: string) => void;
  add: (record: SessionRecord) => void;
}

const SettingsContext = createContext<SettingsValue | undefined>(undefined);
const HealthContext = createContext<HealthValue | undefined>(undefined);
const SessionContext = createContext<SessionValue | undefined>(undefined);

const THEME_KEY = "agentops.theme";
const BASE_KEY = "agentops.apiBase";

export function AppState({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(() => (readLocal(THEME_KEY) === "light" ? "light" : "dark"));
  const [baseUrl, setBaseUrlState] = useState(() => readLocal(BASE_KEY) || DEFAULT_API_BASE);
  const [records, setRecords] = useState<SessionRecord[]>(() => readRecords(sessionStorageSafe()));
  const [selectedId, setSelectedId] = useState<string | undefined>(() => readRecords(sessionStorageSafe())[0]?.id);
  const [health, setHealth] = useState<HealthValue>({ api: "down", mcp: "unknown", ready: false });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const client = createClient(baseUrl);
    let cancelled = false;
    const load = async () => {
      try {
        const status = await client.health();
        let ready = false;
        try {
          const probe = await client.ready();
          ready = probe.httpStatus === 200;
        } catch {
          ready = false;
        }
        if (!cancelled) {
          setHealth({ api: "up", mcp: status.mcp, ready });
        }
      } catch {
        if (!cancelled) {
          setHealth({ api: "down", mcp: "unknown", ready: false });
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [baseUrl]);

  const settings = useMemo<SettingsValue>(() => ({
    baseUrl,
    theme,
    client: createClient(baseUrl),
    setBaseUrl: (value) => {
      const next = value.trim() || DEFAULT_API_BASE;
      setBaseUrlState(next);
      writeLocal(BASE_KEY, next);
    },
    setTheme: (value) => {
      setThemeState(value);
      writeLocal(THEME_KEY, value);
    },
  }), [baseUrl, theme]);

  const session = useMemo<SessionValue>(() => ({
    records,
    selectedId,
    select: setSelectedId,
    add: (record) => {
      const next = writeRecords(sessionStorageSafe(), [record, ...records.filter((item) => item.id !== record.id)]);
      setRecords(next);
      setSelectedId(record.id);
    },
  }), [records, selectedId]);

  return (
    <SettingsContext.Provider value={settings}>
      <HealthContext.Provider value={health}>
        <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
      </HealthContext.Provider>
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (value === undefined) {
    throw new Error("Configuração indisponível.");
  }
  return value;
}

export function useHealth(): HealthValue {
  const value = useContext(HealthContext);
  if (value === undefined) {
    throw new Error("Estado de saúde indisponível.");
  }
  return value;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === undefined) {
    throw new Error("Sessão indisponível.");
  }
  return value;
}

function readLocal(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* preferência local opcional */
  }
}

function sessionStorageSafe(): Storage | undefined {
  try {
    return sessionStorage;
  } catch {
    return undefined;
  }
}
