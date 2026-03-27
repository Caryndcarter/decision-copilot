/**
 * Anthropic LLM Provider
 *
 * SERVER-ONLY: Do not import from client/UI code.
 */

import "server-only";
import type {
  LLMClient,
  LLMMessage,
  LLMRequestOptions,
  LLMResponse,
  LLMError,
  WebSearchSource,
} from "./types";

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MODEL = "claude-sonnet-4-6";
const DEFAULT_MAX_TOKENS = 4096;
const API_VERSION = "2023-06-01";

function getApiKey(): string {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw createError("MISSING_API_KEY", "ANTHROPIC_API_KEY environment variable is not set");
  }
  return key;
}

function createError(code: string, message: string, retryable = false): LLMError {
  return { code, message, provider: "anthropic", retryable };
}

function safeJsonParse(str: string): unknown {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

function normalizeMessages(prompt: string | LLMMessage[]): {
  system?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
} {
  if (typeof prompt === "string") {
    return {
      messages: [{ role: "user", content: prompt }],
    };
  }

  // Extract system message if present (Anthropic handles it separately)
  const systemMessage = prompt.find((m) => m.role === "system");
  const otherMessages = prompt
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

  return {
    system: systemMessage?.content,
    messages: otherMessages,
  };
}

export async function run(
  prompt: string | LLMMessage[],
  options: LLMRequestOptions = {}
): Promise<LLMResponse> {
  const apiKey = getApiKey();
  const { system, messages } = normalizeMessages(prompt);
  const model = options.model ?? DEFAULT_MODEL;

  const requestBody: Record<string, unknown> = {
    model,
    messages,
    max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
    temperature: options.temperature ?? 0.7,
  };

  if (system) {
    requestBody.system = system;
  }

  // Structured JSON tool OR hosted web search (not both in one request).
  if (options.schema) {
    requestBody.tools = [
      {
        name: "structured_response",
        description: "Return a structured response matching the schema",
        input_schema: options.schema,
      },
    ];
    requestBody.tool_choice = { type: "tool", name: "structured_response" };
  } else if (options.enableWebSearch) {
    requestBody.tools = [
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 8,
      },
    ];
  }

  const response = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": API_VERSION,
    },
    body: JSON.stringify(requestBody),
  });

  const rawBody = await response.text();

  if (!response.ok) {
    let message = `Anthropic API error: ${response.status}`;
    if (rawBody?.trim()) {
      try {
        const error = JSON.parse(rawBody) as { error?: { message?: string }; message?: string };
        message = error?.error?.message ?? error?.message ?? message;
      } catch {
        message = rawBody.slice(0, 200);
      }
    }
    const retryable = response.status >= 500 || response.status === 429;
    throw createError(`HTTP_${response.status}`, message, retryable);
  }

  let data: Record<string, unknown>;
  if (!rawBody?.trim()) {
    throw createError("EMPTY_RESPONSE", "Anthropic returned an empty response", true);
  }
  try {
    data = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw createError("INVALID_JSON", `Anthropic response was not valid JSON: ${rawBody.slice(0, 100)}`, true);
  }

  let content = "";
  let parsed: unknown;
  const webSources: WebSearchSource[] = [];
  const seenUris = new Set<string>();

  const pushSource = (uri: string | undefined, title?: string) => {
    if (!uri || seenUris.has(uri)) return;
    seenUris.add(uri);
    webSources.push({ uri, title });
  };

  const blocks = Array.isArray(data.content) ? data.content : [];
  for (const block of blocks) {
    const b = block as Record<string, unknown>;
    const type = b.type as string | undefined;

    if (type === "text" && typeof b.text === "string") {
      content += b.text;
      if (!parsed && options.schema && b.text.trim().startsWith("{")) {
        const obj = safeJsonParse(b.text.trim());
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsed = obj;
        }
      }
      const citations = b.citations as Array<{ url?: string; title?: string }> | undefined;
      for (const c of citations ?? []) {
        pushSource(c.url, c.title);
      }
    } else if (type === "tool_use" && b.name === "structured_response") {
      const input = b.input;
      if (input !== undefined && input !== null) {
        parsed = typeof input === "string" ? safeJsonParse(input) : input;
        content = typeof parsed === "object" && parsed !== null ? JSON.stringify(parsed) : String(input);
      }
    } else if (type === "web_search_tool_result") {
      const inner = b.content;
      const rows = Array.isArray(inner) ? inner : [];
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const r = row as { type?: string; url?: string; title?: string };
        if (r.type === "web_search_result") {
          pushSource(r.url, r.title);
        }
      }
    }
  }

  const usage = data.usage as { input_tokens?: number; output_tokens?: number } | undefined;
  const modelOut = typeof data.model === "string" ? data.model : model;
  const stopReason = typeof data.stop_reason === "string" ? data.stop_reason : undefined;

  return {
    content,
    parsed,
    usage:
      usage && (usage.input_tokens !== undefined || usage.output_tokens !== undefined)
        ? {
            promptTokens: usage.input_tokens ?? 0,
            completionTokens: usage.output_tokens ?? 0,
            totalTokens: (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
          }
        : undefined,
    meta: {
      model: modelOut,
      provider: "anthropic",
      finishReason: stopReason,
    },
    ...(webSources.length ? { webSearch: { sources: webSources } } : {}),
  };
}

// Export a client object matching the LLMClient interface
export const anthropic: LLMClient = { run };
