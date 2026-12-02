import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentConfig,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";

import {
  AIProviderError,
  type AIProvider,
  type ConversationMessage,
  type GenerateParams,
  type GenerateResult,
  type ModelToolCall,
  type ToolDefinition,
} from "../types/ai-provider.js";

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
  generateContent?: (request: {
    model: string;
    contents: string | Content[];
    config: GenerateContentConfig;
  }) => Promise<GenerateContentResponse>;
}

export class GeminiProvider implements AIProvider {
  readonly id = PROVIDER_ID;
  readonly model: string;

  private readonly apiKey: string | undefined;
  private readonly generateContentOverride: GeminiProviderOptions["generateContent"];
  private client: GoogleGenAI | undefined;

  constructor(options?: GeminiProviderOptions) {
    const source = options?.env ?? readProcessEnv();
    this.apiKey = normalize(options?.apiKey ?? source.GEMINI_API_KEY);
    this.model = normalize(options?.model ?? source.GEMINI_MODEL) ?? DEFAULT_MODEL;
    this.generateContentOverride = options?.generateContent;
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
      const request = {
        model: this.model,
        contents: toGeminiContents(params),
        config: {
          ...buildConfig(params),
          abortSignal: controller.signal,
        },
      };
      const response =
        this.generateContentOverride === undefined
          ? await this.getClient(this.apiKey).models.generateContent(request)
          : await this.generateContentOverride(request);
      const toolCalls = readModelToolCalls(response);
      const text = response.text?.trim() ?? "";
      if (toolCalls.length === 0 && text === "") {
        throw new AIProviderError("O Gemini devolveu uma resposta vazia.", "invalid_response");
      }
      return {
        text,
        provider: this.id,
        model: this.model,
        ...(toolCalls.length === 0 ? {} : { toolCalls }),
      };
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

  const useTools = params.tools !== undefined && params.tools.length > 0;
  if (!useTools && params.responseFormat === "json") {
    config.responseMimeType = "application/json";
    if (params.jsonSchema !== undefined) {
      config.responseJsonSchema = params.jsonSchema;
    }
  }
  if (useTools && params.tools !== undefined) {
    config.tools = [{ functionDeclarations: toFunctionDeclarations(params.tools) }];
  }

  return config;
}

export function toFunctionDeclarations(tools: ToolDefinition[]): FunctionDeclaration[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.inputSchema,
  }));
}

export function toGeminiContents(params: GenerateParams): string | Content[] {
  if (params.messages === undefined || params.messages.length === 0) {
    return params.prompt;
  }
  const contents: Content[] = [];
  for (const message of params.messages) {
    const content = toContent(message);
    if (content !== undefined) {
      contents.push(content);
    }
  }
  return contents.length === 0 ? params.prompt : contents;
}

export function readModelToolCalls(response: GenerateContentResponse): ModelToolCall[] {
  const fromParts = readCallsFromParts(response);
  if (fromParts.length > 0) {
    return fromParts;
  }
  const calls = response.functionCalls ?? [];
  const parsed: ModelToolCall[] = [];
  for (const call of calls) {
    if (typeof call.name !== "string" || call.name === "") {
      continue;
    }
    const args = isRecord(call.args) ? call.args : {};
    parsed.push({
      name: call.name,
      arguments: args,
      ...(typeof call.id === "string" && call.id !== "" ? { id: call.id } : {}),
    });
  }
  return parsed;
}

function readCallsFromParts(response: GenerateContentResponse): ModelToolCall[] {
  const parts = response.candidates?.[0]?.content?.parts;
  if (parts === undefined) {
    return [];
  }
  const parsed: ModelToolCall[] = [];
  for (const part of parts) {
    const call = part.functionCall;
    if (call === undefined || typeof call.name !== "string" || call.name === "") {
      continue;
    }
    const signature = part.thoughtSignature;
    parsed.push({
      name: call.name,
      arguments: isRecord(call.args) ? call.args : {},
      ...(typeof call.id === "string" && call.id !== "" ? { id: call.id } : {}),
      ...(typeof signature === "string" && signature !== "" ? { thoughtSignature: signature } : {}),
    });
  }
  return parsed;
}

function toContent(message: ConversationMessage): Content | undefined {
  if (message.role === "user") {
    return { role: "user", parts: [{ text: message.text ?? "" }] };
  }
  if (message.role === "model") {
    const parts: Part[] = [];
    if (message.text !== undefined && message.text !== "") {
      parts.push({ text: message.text });
    }
    for (const call of message.toolCalls ?? []) {
      parts.push({
        functionCall: {
          name: call.name,
          args: call.arguments,
          ...(call.id === undefined ? {} : { id: call.id }),
        },
        ...(call.thoughtSignature === undefined ? {} : { thoughtSignature: call.thoughtSignature }),
      });
    }
    return parts.length === 0 ? undefined : { role: "model", parts };
  }
  const name = message.toolName ?? "tool";
  return {
    role: "user",
    parts: [
      {
        functionResponse: {
          name,
          response: toResponseObject(message.toolResult),
          ...(message.toolCallId === undefined ? {} : { id: message.toolCallId }),
        },
      },
    ],
  };
}

function toResponseObject(value: unknown): Record<string, unknown> {
  if (isRecord(value)) {
    return value;
  }
  return { value: value ?? null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
