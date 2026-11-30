import { AIProviderError } from "@agentops/ai-provider";
import { investigationLimits, OrchestratorError, type InvestigationRunner } from "@agentops/agent-core";
import Fastify, { type FastifyInstance } from "fastify";

export interface CreateAppOptions {
  orchestrator: InvestigationRunner;
  logger?: boolean;
  mcpStatus?: () => "up" | "down";
}

export function createApp(options: CreateAppOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  app.get("/health", async () => ({
    status: "ok",
    mcp: options.mcpStatus?.() ?? "down",
  }));

  app.get("/ready", async (_request, reply) => {
    const mcp = options.mcpStatus?.() ?? "down";
    if (mcp !== "up") {
      return reply.code(503).send({ status: "not_ready", mcp });
    }
    return { status: "ready", mcp: "up" };
  });

  app.post("/chat", async (request, reply) => {
    const message = readMessage(request.body);
    if (message === undefined) {
      return reply.code(400).send({
        error: "validation",
        message: "O campo message é obrigatório.",
      });
    }
    if (message.length > investigationLimits.maxMessageLength) {
      return reply.code(400).send({
        error: "validation",
        message: `A mensagem excede o limite de ${investigationLimits.maxMessageLength} caracteres.`,
      });
    }

    try {
      return await options.orchestrator.run(message);
    } catch (error) {
      request.log.error(error);
      if (error instanceof AIProviderError && error.code === "timeout") {
        return reply.code(504).send({
          error: error.code,
          message: "A chamada ao provedor excedeu o tempo limite.",
        });
      }
      if (
        error instanceof AIProviderError &&
        (error.code === "unavailable" || error.code === "configuration")
      ) {
        return reply.code(503).send({
          error: error.code,
          message: "O provedor de IA está indisponível.",
        });
      }
      if (error instanceof AIProviderError) {
        return reply.code(502).send({
          error: error.code,
          message: "O provedor devolveu uma resposta inválida.",
        });
      }
      if (error instanceof OrchestratorError) {
        return reply.code(502).send({
          error: error.code,
          message: error.message,
        });
      }
      return reply.code(500).send({
        error: "internal",
        message: "Erro interno inesperado.",
      });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error);
    const statusCode = readStatusCode(error);
    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: "validation",
        message: "O corpo da requisição é inválido.",
      });
    }
    return reply.code(500).send({
      error: "internal",
      message: "Erro interno inesperado.",
    });
  });

  return app;
}

function readStatusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) {
    return undefined;
  }
  return typeof error.statusCode === "number" ? error.statusCode : undefined;
}

function readMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("message" in body)) {
    return undefined;
  }
  if (typeof body.message !== "string") {
    return undefined;
  }
  const message = body.message.trim();
  return message === "" ? undefined : message;
}
