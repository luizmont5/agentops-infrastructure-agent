export type ResponseFormat = "text" | "json";

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ModelToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface ConversationMessage {
  role: "user" | "model" | "tool";
  text?: string;
  toolCalls?: ModelToolCall[];
  toolName?: string;
  toolCallId?: string;
  toolResult?: unknown;
}

export interface GenerateParams {
  systemInstruction?: string;
  prompt: string;
  responseFormat?: ResponseFormat;
  jsonSchema?: object;
  timeoutMs?: number;
  tools?: ToolDefinition[];
  messages?: ConversationMessage[];
}

export interface GenerateResult {
  text: string;
  provider: string;
  model: string;
  toolCalls?: ModelToolCall[];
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
