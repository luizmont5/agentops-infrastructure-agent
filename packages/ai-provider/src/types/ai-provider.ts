export type ResponseFormat = "text" | "json";

export interface GenerateParams {
  systemInstruction?: string;
  prompt: string;
  responseFormat?: ResponseFormat;
  jsonSchema?: object;
  timeoutMs?: number;
}

export interface GenerateResult {
  text: string;
  provider: string;
  model: string;
}

export interface AIProvider {
  readonly id: string;
  readonly model: string;
  generate(params: GenerateParams): Promise<GenerateResult>;
}

export type AIProviderErrorCode = "configuration" | "unavailable" | "invalid_response" | "timeout";

export class AIProviderError extends Error {
  readonly code: AIProviderErrorCode;

  constructor(message: string, code: AIProviderErrorCode, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AIProviderError";
    this.code = code;
  }
}
