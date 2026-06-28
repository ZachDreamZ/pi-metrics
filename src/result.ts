// ── Standard pi.dev tool response helper ──

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  details: Record<string, unknown>;
}

export function toolResult(text: string, details: Record<string, unknown> = {}): ToolResult {
  return {
    content: [{ type: "text" as const, text }],
    details,
  };
}
