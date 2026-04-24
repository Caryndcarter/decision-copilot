"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DecisionBrief } from "@/types/decision";
import { ResearchMarkdown } from "./research-markdown";

export type UnifiedBriefChatMessage = { role: "user" | "assistant"; content: string };

export interface UnifiedBriefChatProps {
  runId: string;
  unifiedBrief: DecisionBrief | null | undefined;
  initialMessages: UnifiedBriefChatMessage[];
  onMessagesUpdated: (messages: UnifiedBriefChatMessage[]) => void;
  /** When false, omit the violet title strip (e.g. parent aside supplies a “Discuss” header). Default true. */
  showChromeHeader?: boolean;
  /** Merged onto the root wrapper (e.g. `rounded-none border-0 shadow-none mt-0` in a sidebar card). */
  className?: string;
  /** Message list max height; defaults work for standalone page and wider sidebar. */
  messagesMaxHeightClassName?: string;
}

export function UnifiedBriefChat({
  runId,
  unifiedBrief,
  initialMessages,
  onMessagesUpdated,
  showChromeHeader = true,
  className = "",
  messagesMaxHeightClassName = "max-h-[min(420px,50vh)] lg:max-h-[min(480px,calc(100vh-16rem))]",
}: UnifiedBriefChatProps) {
  const [messages, setMessages] = useState<UnifiedBriefChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const initialJson = JSON.stringify(initialMessages);
  useEffect(() => {
    setMessages(JSON.parse(initialJson) as UnifiedBriefChatMessage[]);
  }, [runId, initialJson]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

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
      const res = await fetch("/api/decision/run/unified-brief-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          run_id: runId,
          messages: prior,
          newMessage: text,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Request failed (${res.status})`);
        setMessages(prior);
        return;
      }
      const next = data.unified_brief_chat_messages as UnifiedBriefChatMessage[] | undefined;
      if (Array.isArray(next)) {
        setMessages(next);
        onMessagesUpdated(next);
      } else {
        const assistant: UnifiedBriefChatMessage = { role: "assistant", content: data.content ?? "" };
        const merged = [...prior, userMessage, assistant];
        setMessages(merged);
        onMessagesUpdated(merged);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setMessages(prior);
    } finally {
      setLoading(false);
    }
  }, [input, loading, onMessagesUpdated, runId, unifiedBrief]);

  const disabled = !unifiedBrief;

  return (
    <div
      className={`rounded-xl border border-violet-200 bg-white shadow-sm overflow-hidden ${showChromeHeader ? "mt-10" : "mt-0"} ${className}`.trim()}
    >
      {showChromeHeader ? (
        <div className="border-b border-violet-100 bg-violet-50/80 px-4 py-3">
          <h2 className="text-sm font-semibold text-violet-950">Chat about this brief</h2>
          <p className="mt-1 text-xs leading-snug text-violet-900/85">
            Claude (Anthropic) answers from your unified brief and the situation recap.{" "}
            {disabled ? "Generate the unified brief on this page first to enable chat." : "History is saved on this run."}
          </p>
        </div>
      ) : null}

      <div
        ref={listRef}
        className={`${messagesMaxHeightClassName} min-h-[180px] overflow-y-auto p-4 space-y-4`}
        aria-label="Unified brief chat messages"
      >
        {messages.length === 0 && !loading && !disabled && (
          <p className="text-sm text-zinc-500">
            Ask for a shorter summary, challenge an assumption, or explore tradeoffs and next steps.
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
                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-violet-400 border-t-transparent align-middle"
                aria-hidden
              />
              <span className="ml-2 align-middle">Claude is thinking…</span>
            </div>
          </div>
        )}
      </div>

      <form
        className="border-t border-zinc-200 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={disabled ? "Generate a unified brief first…" : "Ask about this unified brief…"}
          disabled={loading || disabled}
          rows={3}
          className="w-full resize-y rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-800 placeholder-zinc-400 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-60"
          aria-label="Message for unified brief chat"
        />
        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={loading || disabled || !input.trim()}
            className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-violet-800 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
