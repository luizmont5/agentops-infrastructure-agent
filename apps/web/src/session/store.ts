import type { InvestigationResult } from "../types/api.js";

const STORAGE_KEY = "agentops.investigations";
const MAX_RECORDS = 20;

export interface SessionSuccess {
  kind: "result";
  id: string;
  submittedAt: string;
  durationMs: number;
  message: string;
  result: InvestigationResult;
}

export interface SessionFailure {
  kind: "error";
  id: string;
  submittedAt: string;
  durationMs: number;
  message: string;
  status: number;
  code: string;
  errorMessage: string;
}

export type SessionRecord = SessionSuccess | SessionFailure;

export function readRecords(storage: Storage | undefined): SessionRecord[] {
  if (storage === undefined) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isRecord).slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

export function writeRecords(storage: Storage | undefined, records: SessionRecord[]): SessionRecord[] {
  const next = records.slice(0, MAX_RECORDS);
  storage?.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

function isRecord(value: unknown): value is SessionRecord {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const kind = "kind" in value ? value.kind : undefined;
  return kind === "result" || kind === "error";
}
