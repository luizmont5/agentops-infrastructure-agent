export interface ToolErrorBody {
  code: "device_not_found" | "interface_not_found";
  device_id: string;
  interface_name?: string;
}

export function toolSuccess(data: object) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function toolError(body: ToolErrorBody) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(body) }],
    structuredContent: body,
  };
}
