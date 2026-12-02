import type { HealthResponse, InvestigationResult, ReadyResponse } from "../types/api.js";

export const INVESTIGATION_TIMEOUT_MS = 240_000;
export const HEALTH_TIMEOUT_MS = 5_000;
export const DEFAULT_API_BASE = "/api";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export interface AgentOpsClient {
  health(): Promise<HealthResponse>;
  ready(): Promise<ReadyResponse>;
  investigate(message: string): Promise<InvestigationResult>;
}

export function createClient(baseUrl: string, fetchImpl: typeof fetch = fetch): AgentOpsClient {
  const root = baseUrl.trim().replace(/\/$/, "") || DEFAULT_API_BASE;

  return {
    async health() {
      const response = await send(fetchImpl, `${root}/health`, { method: "GET" }, HEALTH_TIMEOUT_MS);
      if (!response.ok) {
        throw await toError(response);
      }
      const body = await readJson(response);
      if (!isRecord(body) || (body.mcp !== "up" && body.mcp !== "down")) {
        throw new ApiError(502, "invalid_response", "A API devolveu um health check inválido.");
      }
      return { status: "ok", mcp: body.mcp };
    },

    async ready() {
      const response = await send(fetchImpl, `${root}/ready`, { method: "GET" }, HEALTH_TIMEOUT_MS);
      if (response.status !== 200 && response.status !== 503) {
        throw await toError(response);
      }
      const body = await readJson(response);
      if (!isRecord(body) || (body.mcp !== "up" && body.mcp !== "down")) {
        throw new ApiError(502, "invalid_response", "A API devolveu um readiness check inválido.");
      }
      const status = body.status === "ready" ? "ready" : "not_ready";
      return { httpStatus: response.status === 200 ? 200 : 503, status, mcp: body.mcp };
    },

    async investigate(message) {
      const response = await send(
        fetchImpl,
        `${root}/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ message }),
        },
        INVESTIGATION_TIMEOUT_MS,
      );
      if (!response.ok) {
        throw await toError(response);
      }
      const body = await readJson(response);
      if (!isInvestigation(body)) {
        throw new ApiError(502, "invalid_response", "A API devolveu uma investigação inválida.");
      }
      return body;
    },
  };
}

async function send(fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (isAbort(error)) {
      const message =
        timeoutMs >= INVESTIGATION_TIMEOUT_MS
          ? "A investigação excedeu o tempo limite do cliente."
          : "A API não respondeu a tempo.";
      throw new ApiError(504, "timeout", message);
    }
    throw new ApiError(0, "unavailable", "A API está indisponível.");
  } finally {
    clearTimeout(timer);
  }
}

async function toError(response: Response): Promise<ApiError> {
  const body = await readJson(response);
  const code = isRecord(body) && typeof body.error === "string" ? body.error : "http";
  const message =
    isRecord(body) && typeof body.message === "string" && body.message.trim() !== ""
      ? body.message
      : `A API respondeu HTTP ${response.status}.`;
  if (response.status === 429) {
    return new ApiError(429, "rate_limit", message);
  }
  return new ApiError(response.status, code, message);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInvestigation(value: unknown): value is InvestigationResult {
  if (!isRecord(value) || !isRecord(value.report) || !isRecord(value.trace)) {
    return false;
  }
  return typeof value.answer === "string" && typeof value.status === "string" && typeof value.stopReason === "string";
}
