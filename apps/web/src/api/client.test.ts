import { describe, expect, it, vi } from "vitest";

import { ApiError, createClient } from "./client.js";

const result = {
  answer: "Sem incidente sustentado.",
  selectedAgent: "diagnostic-agent",
  provider: "fake",
  model: "fake-model",
  report: { investigationId: "inv-1", summary: "ok" },
  executedAgents: ["network-agent"],
  status: "inconclusive",
  stopReason: "Encerrada.",
  trace: { investigationId: "inv-1", tools: [] },
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("cliente da API", () => {
  it("envia um único POST e devolve a investigação", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, result));
    const client = createClient("http://api.test", fetchImpl);

    await expect(client.investigate("queda no ap-02")).resolves.toMatchObject({
      status: "inconclusive",
      report: { investigationId: "inv-1" },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0];
    expect(call?.[0]).toBe("http://api.test/chat");
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({ message: "queda no ap-02" });
  });

  it.each([
    [400, "validation", "O campo message é obrigatório."],
    [502, "invalid_response", "O provedor devolveu uma resposta inválida."],
    [503, "unavailable", "O provedor de IA está indisponível."],
    [504, "timeout", "A chamada ao provedor excedeu o tempo limite."],
  ])("preserva HTTP %s sem repetir a chamada", async (status, code, message) => {
    const fetchImpl = vi.fn(async () => jsonResponse(status, { error: code, message }));
    const client = createClient("/api", fetchImpl);

    await expect(client.investigate("incidente")).rejects.toMatchObject({ status, code, message });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("trata HTTP 429 como limite e não tenta de novo", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(429, { error: "rate_limit", message: "Cota esgotada." }));
    const client = createClient("/api", fetchImpl);

    await expect(client.investigate("incidente")).rejects.toMatchObject({
      status: 429,
      code: "rate_limit",
      message: "Cota esgotada.",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("distingue API fora do ar de erro do provedor", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("connect ECONNREFUSED");
    });
    const client = createClient("/api", fetchImpl);

    await expect(client.health()).rejects.toMatchObject({
      status: 0,
      code: "unavailable",
      message: "A API está indisponível.",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("aceita readiness 503 como MCP fora, sem lançar erro", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(503, { status: "not_ready", mcp: "down" }));
    const client = createClient("/api", fetchImpl);

    await expect(client.ready()).resolves.toEqual({
      httpStatus: 503,
      status: "not_ready",
      mcp: "down",
    });
  });

  it("converte abort em timeout do cliente", async () => {
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    });
    vi.useFakeTimers();
    const client = createClient("/api", fetchImpl as typeof fetch);
    const pending = client.investigate("incidente");
    const assertion = expect(pending).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(240_000);
    await assertion;
    await expect(pending).rejects.toMatchObject({ code: "timeout", status: 504 });
    vi.useRealTimers();
  });
});
