"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DecisionBrief, DecisionRunResult, LLMProviderName } from "@/types/decision";
import { ResearchMarkdown } from "./research-markdown";

/** When set, merged into chat context so models see unsaved Unified Brief edits. */
export type GetUnifiedBriefOverride = () => DecisionBrief | null;

export type UnifiedBriefChatMessage = { role: "user" | "assistant"; content: string };

export type UnifiedBriefChatPersistPatch = Pick<
  DecisionRunResult,
  "unified_brief_chat_by_provider" | "unified_brief_chat_messages" | "decision_brief_best_of_worlds"
>;

const CHAT_PROVIDERS: LLMProviderName[] = ["anthropic", "openai", "gemini"];

function messagesForProvider(
  provider: LLMProviderName,
  by: DecisionRunResult["unified_brief_chat_by_provider"] | undefined,
  legacy: DecisionRunResult["unified_brief_chat_messages"] | undefined
): UnifiedBriefChatMessage[] {
  const fromBy = by?.[provider];
  if (fromBy && fromBy.length > 0) return fromBy;
  if (provider === "anthropic" && legacy?.length) return legacy;
  return [];
}

function providerLabel(p: LLMProviderName): string {
  if (p === "anthropic") return "Anthropic";
  if (p === "openai") return "OpenAI";
  return "Gemini";
}

function thinkingLabel(p: LLMProviderName): string {
  if (p === "anthropic") return "Claude is thinking…";
  if (p === "openai") return "ChatGPT is thinking…";
  return "Gemini is thinking…";
}

export interface UnifiedBriefChatProps {
  runId: string;
  unifiedBrief: DecisionBrief | null | undefined;
  unifiedBriefChatByProvider?: DecisionRunResult["unified_brief_chat_by_provider"];
  /** Pre–per-provider threads: treated as the Anthropic thread when `by_provider.anthropic` is absent. */
  unifiedBriefChatMessagesLegacy?: DecisionRunResult["unified_brief_chat_messages"];
  onMessagesUpdated: (patch: UnifiedBriefChatPersistPatch) => void;
  /** After user reverts an in-place overwrite (full storage run from API). */
  onUnifiedBriefRevertComplete?: (run: DecisionRunResult) => void;
  /** Latest in-editor Unified Brief; sent with each message so all providers see unsaved edits. */
  getUnifiedBriefOverride?: GetUnifiedBriefOverride;
  /** When false, omit the indigo title strip (e.g. parent aside supplies a “Discuss” header). Default true. */
  showChromeHeader?: boolean;
  /** Merged onto the root wrapper (e.g. `rounded-none border-0 shadow-none mt-0` in a sidebar card). */
  className?: string;
  /** Message list max height; defaults work for standalone page and wider sidebar. */
  messagesMaxHeightClassName?: string;
  /**
   * When true (Unified Brief sidebar), root is a flex column filling the parent; the thread scrolls
   * with `flex-1 min-h-0` so the composer stays on screen. Ignores fixed `messagesMaxHeightClassName`.
   */
  embedInSidebar?: boolean;
}

export function UnifiedBriefChat({
  runId,
  unifiedBrief,
  unifiedBriefChatByProvider,
  unifiedBriefChatMessagesLegacy,
  onMessagesUpdated,
  onUnifiedBriefRevertComplete,
  getUnifiedBriefOverride,
  showChromeHeader = true,
  className = "",
  messagesMaxHeightClassName = "max-h-[min(420px,50vh)] lg:max-h-[min(480px,calc(100vh-16rem))]",
  embedInSidebar = false,
}: UnifiedBriefChatProps) {
  const [chatProvider, setChatProvider] = useState<LLMProviderName>("anthropic");
  const [messages, setMessages] = useState<UnifiedBriefChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [briefOverwritePrompt, setBriefOverwritePrompt] = useState<{ snapshotBefore: DecisionBrief } | null>(null);
  const [revertBriefLoading, setRevertBriefLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const threadsFingerprint = JSON.stringify({
    runId,
    by: unifiedBriefChatByProvider,
    leg: unifiedBriefChatMessagesLegacy,
    p: chatProvider,
  });

  useEffect(() => {
    setMessages(messagesForProvider(chatProvider, unifiedBriefChatByProvider, unifiedBriefChatMessagesLegacy));
    // threadsFingerprint captures runId, provider, and thread payloads from the parent run.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally single serialized gate
  }, [threadsFingerprint]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    setBriefOverwritePrompt(null);
  }, [runId]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || loading || !unifiedBrief) return;
    const prior = messagesRef.current;
    setInput("");
    setError(null);
    const userMessage: UnifiedBriefChatMessage = { role: "user", content: text };
    setMessages([...prior, userMessage]);
    setLoading(true);
    try {
      const snap = getUnifiedBriefOverride?.() ?? null;
      const res = await fetch("/api/decision/run/unified-brief-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          run_id: runId,
          llm_provider: chatProvider,
          messages: prior,
          newMessage: text,
          ...(snap ? { unified_brief_override: snap } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Request failed (${res.status})`);
        setMessages(prior);
        return;
      }
      const by = data.unified_brief_chat_by_provider as DecisionRunResult["unified_brief_chat_by_provider"] | undefined;
      const legacy = data.unified_brief_chat_messages as DecisionRunResult["unified_brief_chat_messages"] | undefined;
      const briefPatch =
        data.brief_updated && data.decision_brief_best_of_worlds
          ? (data.decision_brief_best_of_worlds as DecisionBrief)
          : undefined;
      const briefFields = briefPatch ? { decision_brief_best_of_worlds: briefPatch } : {};
      if (
        data.brief_updated &&
        data.brief_snapshot_before &&
        typeof data.brief_snapshot_before === "object"
      ) {
        setBriefOverwritePrompt({ snapshotBefore: data.brief_snapshot_before as DecisionBrief });
      }
      if (by && typeof by === "object") {
        const thread = messagesForProvider(chatProvider, by, legacy);
        setMessages(thread);
        onMessagesUpdated({
          unified_brief_chat_by_provider: by,
          ...(typeof legacy !== "undefined" ? { unified_brief_chat_messages: legacy } : {}),
          ...briefFields,
        });
      } else {
        const assistant: UnifiedBriefChatMessage = { role: "assistant", content: data.content ?? "" };
        const merged = [...prior, userMessage, assistant];
        setMessages(merged);
        onMessagesUpdated({
          unified_brief_chat_by_provider: {
            ...(unifiedBriefChatByProvider ?? {}),
            [chatProvider]: merged,
          },
          ...(chatProvider === "anthropic" ? { unified_brief_chat_messages: merged } : {}),
          ...briefFields,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setMessages(prior);
    } finally {
      setLoading(false);
    }
  }, [
    chatProvider,
    getUnifiedBriefOverride,
    input,
    loading,
    onMessagesUpdated,
    runId,
    unifiedBrief,
    unifiedBriefChatByProvider,
  ]);

  async function revertUnifiedBriefOverwrite() {
    if (!briefOverwritePrompt || !onUnifiedBriefRevertComplete) return;
    setRevertBriefLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/decision/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "update_best_of_worlds_brief",
          run_id: runId,
          decision_brief_best_of_worlds: briefOverwritePrompt.snapshotBefore,
        }),
      });
      const run = (await res.json()) as DecisionRunResult & { error?: string };
      if (!res.ok) {
        setError(typeof run.error === "string" ? run.error : "Could not revert brief");
        return;
      }
      onUnifiedBriefRevertComplete(run);
      setBriefOverwritePrompt(null);
    } catch {
      setError("Could not revert brief");
    } finally {
      setRevertBriefLoading(false);
    }
  }

  const disabled = !unifiedBrief;

  const messagesListClassName = embedInSidebar
    ? "min-h-0 flex-1 overflow-y-auto p-4 space-y-4"
    : `${messagesMaxHeightClassName} min-h-[180px] overflow-y-auto p-4 space-y-4`;

  return (
    <div
      className={`rounded-xl border border-indigo-200 bg-white shadow-sm overflow-hidden ${showChromeHeader ? "mt-10" : "mt-0"} ${embedInSidebar ? "flex min-h-0 flex-1 flex-col" : ""} ${className}`.trim()}
    >
      {showChromeHeader ? (
        <div className="shrink-0 border-b border-indigo-100 bg-indigo-50/80 px-4 py-3">
          <h2 className="text-sm font-semibold text-indigo-950">Chat about this brief</h2>
          <p className="mt-1 text-xs leading-snug text-indigo-950/85">
            Pick a model below. Each one sees your Unified Brief and the same merged inputs. The Unified Brief itself is
            always written by Anthropic; other models discuss that artifact. If you ask clearly to add or change next
            steps, key considerations, or other brief fields, the model can persist those edits—existing wording may be
            replaced; you can revert from the banner below the thread.{" "}
            {disabled ? "Generate the Unified Brief on this page first to enable chat." : "History is saved per model."}
          </p>
        </div>
      ) : null}

      <div className="shrink-0 border-b border-indigo-100/80 bg-indigo-50/50 px-4 py-2.5 print:hidden">
        <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-indigo-900/60">Discuss with</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chat model provider">
          {CHAT_PROVIDERS.map((p) => (
            <button
              key={p}
              type="button"
              disabled={disabled || loading}
              onClick={() => setChatProvider(p)}
              aria-pressed={chatProvider === p}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                chatProvider === p
                  ? "bg-indigo-600 text-white shadow-sm hover:bg-indigo-700"
                  : "border border-zinc-200 bg-white text-zinc-700 hover:border-indigo-200 hover:bg-indigo-50/80"
              } disabled:opacity-50`}
            >
              {providerLabel(p)}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={listRef}
        className={messagesListClassName}
        aria-label="Unified Brief chat messages"
      >
        {messages.length === 0 && !loading && !disabled && (
          <p className="text-sm text-zinc-500">
            Ask for a shorter summary, challenge an assumption, or explore tradeoffs and next steps—with{" "}
            {providerLabel(chatProvider)}.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
                m.role === "user" ? "bg-indigo-600 text-white" : "bg-zinc-100 text-zinc-800"
              }`}
            >
              {m.role === "assistant" ? (
                <div className="min-w-0">
                  <ResearchMarkdown source={m.content} />
                </div>
              ) : (
                <p className="whitespace-pre-wrap">{m.content}</p>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-600">
              <span
                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent align-middle"
                aria-hidden
              />
              <span className="ml-2 align-middle">{thinkingLabel(chatProvider)}</span>
            </div>
          </div>
        )}
      </div>

      {briefOverwritePrompt ? (
        <div
          className="shrink-0 border-t border-amber-200 bg-amber-50 px-4 py-3 print:hidden"
          role="status"
          aria-live="polite"
        >
          <p className="text-sm font-medium text-amber-950">Unified Brief was overwritten</p>
          <p className="mt-1 text-xs leading-snug text-amber-900/90">
            The model saved changes that replace existing brief text. Keep them, or revert to the version from before
            this reply.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={revertBriefLoading}
              onClick={() => setBriefOverwritePrompt(null)}
              className="rounded-md bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-900 disabled:opacity-50"
            >
              Keep changes
            </button>
            <button
              type="button"
              disabled={revertBriefLoading || !onUnifiedBriefRevertComplete}
              onClick={() => void revertUnifiedBriefOverwrite()}
              className="rounded-md border border-amber-700 bg-white px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50"
            >
              {revertBriefLoading ? "Reverting…" : "Revert"}
            </button>
          </div>
        </div>
      ) : null}

      <form
        className="shrink-0 border-t border-zinc-200 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={disabled ? "Generate a Unified Brief first…" : `Ask ${providerLabel(chatProvider)} about this Unified Brief…`}
          disabled={loading || disabled}
          rows={3}
          className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-800 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60"
          aria-label="Message for Unified Brief chat"
        />
        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={loading || disabled || !input.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
