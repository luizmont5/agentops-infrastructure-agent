import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";

import { AIProviderError, type AIProvider, type GenerateParams, type GenerateResult } from "../types/ai-provider.js";

const DEFAULT_MODEL = "gemini-3.8-flash";
const PROVIDER_ID = "gemini";

export interface GeminiProviderEnv {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  env?: GeminiProviderEnv;
}

export class GeminiProvider implements AIProvider {
  readonly id = PROVIDER_ID;
  readonly model: string;

  private readonly apiKey: string | undefined;
  private client: GoogleGenAI | undefined;

  constructor(options?: GeminiProviderOptions) {
    const source = options?.env ?? readProcessEnv();
    this.apiKey = normalize(options?.apiKey ?? source.GEMINI_API_KEY);
    this.model = normalize(options?.model ?? source.GEMINI_MODEL) ?? DEFAULT_MODEL;
  }

  async generate(params: GenerateParams): Promise<GenerateResult> {
    if (this.apiKey === undefined) {
      throw new AIProviderError("GEMINI_API_KEY não está configurada.", "configuration");
    }

    const controller = new AbortController();
    const timer =
      params.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            controller.abort();
          }, params.timeoutMs);
    try {
      const response = await this.getClient(this.apiKey).models.generateContent({
        model: this.model,
        contents: params.prompt,
        config: {
          ...buildConfig(params),
          abortSignal: controller.signal,
        },
      });
      const text = response.text?.trim();
      if (text === undefined || text === "") {
        throw new AIProviderError("O Gemini devolveu uma resposta vazia.", "invalid_response");
      }
      return { text, provider: this.id, model: this.model };
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      if (controller.signal.aborted) {
        throw new AIProviderError("A chamada ao Gemini excedeu o tempo limite.", "timeout", { cause: error });
      }
      throw toProviderError(error);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private getClient(apiKey: string): GoogleGenAI {
    this.client ??= new GoogleGenAI({ apiKey });
    return this.client;
  }
}

function buildConfig(params: GenerateParams): GenerateContentConfig {
  // gemini-3.8-flash rejeita thinkingLevel MINIMAL e os parâmetros temperature, topP, topK e candidateCount.
  const config: GenerateContentConfig = {
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
  };

  if (params.systemInstruction !== undefined) {
    config.systemInstruction = params.systemInstruction;
  }

  if (params.responseFormat === "json") {
    config.responseMimeType = "application/json";
    if (params.jsonSchema !== undefined) {
      config.responseJsonSchema = params.jsonSchema;
    }
  }

  return config;
}

function toProviderError(error: unknown): AIProviderError {
  const status = readStatus(error);
  if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
    return new AIProviderError("O Gemini rejeitou a solicitação.", "invalid_response", { cause: error });
  }
  return new AIProviderError("O Gemini está indisponível.", "unavailable", { cause: error });
}

function readStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return undefined;
  }
  return typeof error.status === "number" ? error.status : undefined;
}

function readProcessEnv(): GeminiProviderEnv {
  const env: GeminiProviderEnv = {};
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (apiKey !== undefined) {
    env.GEMINI_API_KEY = apiKey;
  }
  if (model !== undefined) {
    env.GEMINI_MODEL = model;
  }
  return env;
}

function normalize(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
