"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { FreeformResult } from "@/lenses/freeform";

const STORAGE_KEY = "freeformResult";
const CHAT_STORAGE_PREFIX = "freeformChat_";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

// ── Generic analysis renderer ─────────────────────────────────────────────────

function formatKey(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function ValueRenderer({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || value === undefined) return null;

  if (typeof value === "string") {
    return <p className="text-sm text-zinc-700 leading-relaxed">{value}</p>;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return <p className="text-sm font-medium text-zinc-800">{String(value)}</p>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return null;

    if (value.every((item) => typeof item === "string")) {
      return (
        <ul className="space-y-1.5">
          {(value as string[]).map((item, i) => (
            <li key={i} className="flex gap-2 text-sm text-zinc-700 leading-relaxed">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
              {item}
            </li>
          ))}
        </ul>
      );
    }

    if (value.every((item) => typeof item === "object" && item !== null && !Array.isArray(item))) {
      return (
        <div className="space-y-2">
          {(value as Record<string, unknown>[]).map((item, i) => (
            <div key={i} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1">
              {Object.entries(item).map(([k, v]) => (
                <div key={k} className="flex gap-2 text-sm">
                  <span className="shrink-0 font-medium text-zinc-500">{formatKey(k)}:</span>
                  <span className="text-zinc-800">
                    {typeof v === "string" ? v : Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <ValueRenderer key={i} value={item} depth={depth} />
        ))}
      </div>
    );
  }

  if (typeof value === "object") {
    return (
      <div className="space-y-4 pl-4 border-l-2 border-zinc-100 mt-2">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <SectionRenderer key={k} sectionKey={k} value={v} depth={depth + 1} />
        ))}
      </div>
    );
  }

  return null;
}

function SectionRenderer({ sectionKey, value, depth = 0 }: { sectionKey: string; value: unknown; depth?: number }) {
  const label = formatKey(sectionKey);
  if (depth === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-zinc-900 mb-3">{label}</h2>
        <ValueRenderer value={value} depth={0} />
      </div>
    );
  }
  return (
    <div>
      <h3 className="text-sm font-semibold text-zinc-700 mb-2">{label}</h3>
      <ValueRenderer value={value} depth={depth} />
    </div>
  );
}

// ── Chat panel ────────────────────────────────────────────────────────────────

function ChatPanel({ result }: { result: FreeformResult }) {
  const chatKey = CHAT_STORAGE_PREFIX + result.generated_at;

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = sessionStorage.getItem(chatKey);
      const parsed = raw ? (JSON.parse(raw) as ChatMessage[]) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(chatKey, JSON.stringify(messages));
    } catch {}
  }, [chatKey, messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function handleSend() {
    const text = input.trim();
    if (!text || loading) return;

    setInput("");
    setError(null);
    const userMsg: ChatMessage = { role: "user", content: text };
    const next = [...messages, userMsg];
    setMessages(next);
    setLoading(true);

    try {
      const res = await fetch("/api/decision/run/freeform/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages,
          newMessage: text,
          output: result.output,
          intake: result.intake,
        }),
      });

      const data = (await res.json()) as { content?: string; error?: string };

      if (!res.ok) {
        setError(data.error ?? `Error ${res.status}`);
        setMessages(messages); // revert optimistic add
        return;
      }

      setMessages([...next, { role: "assistant", content: data.content ?? "" }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages(messages);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  return (
    <div className="flex flex-col h-full rounded-xl border border-zinc-200 bg-white shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-zinc-100">
        <p className="text-sm font-semibold text-zinc-900">Chat with Claude</p>
        <p className="text-xs text-zinc-400 mt-0.5">Ask about this analysis</p>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
        {messages.length === 0 && (
          <p className="text-sm text-zinc-400 text-center pt-8">
            Ask a question about this analysis.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 px-3.5 py-2.5 text-sm text-white"
                  : "max-w-[85%] rounded-2xl rounded-tl-sm bg-zinc-100 px-3.5 py-2.5 text-sm text-zinc-800"
              }
            >
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-tl-sm bg-zinc-100 px-3.5 py-2.5">
              <span className="flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-zinc-400 animate-bounce"
                    style={{ animationDelay: `${i * 150}ms` }}
                  />
                ))}
              </span>
            </div>
          </div>
        )}
        {error && (
          <p className="text-xs text-red-600 text-center">{error}</p>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-zinc-100 px-3 py-3">
        <div className="flex gap-2 items-end">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about this analysis…"
            rows={2}
            className="flex-1 resize-none rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          <button
            onClick={() => void handleSend()}
            disabled={!input.trim() || loading}
            className="shrink-0 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FreeformResultPage() {
  const [result, setResult] = useState<FreeformResult | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) { setMissing(true); return; }
    try { setResult(JSON.parse(raw) as FreeformResult); }
    catch { setMissing(true); }
  }, []);

  if (missing) {
    return (
      <main className="min-h-screen bg-zinc-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-zinc-600">No result found.</p>
          <Link href="/intake" className="mt-3 inline-block text-sm text-indigo-600 hover:underline">
            ← Back to intake
          </Link>
        </div>
      </main>
    );
  }

  if (!result) {
    return (
      <main className="min-h-screen bg-zinc-50 flex items-center justify-center">
        <p className="text-zinc-500 text-sm">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-50">
      <header className="sticky top-0 z-50 border-b border-zinc-200 bg-white shadow-sm">
        <div className="mx-auto max-w-7xl px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-zinc-900 leading-tight line-clamp-1">
              {result.intake.situation.slice(0, 80)}{result.intake.situation.length > 80 ? "…" : ""}
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Free-form · {result.model} · {new Date(result.generated_at).toLocaleTimeString()}
            </p>
          </div>
          <Link href="/intake" className="shrink-0 text-sm text-zinc-500 hover:text-zinc-700">
            ← New decision
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">

          {/* Analysis */}
          <div className="space-y-4">
            <div className="rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-700">
              Claude chose its own schema for this analysis — sections and field names are model-generated.
            </div>

            {Object.entries(result.output).map(([key, value]) => (
              <SectionRenderer key={key} sectionKey={key} value={value} depth={0} />
            ))}

            <details className="rounded-xl border border-zinc-200 bg-white shadow-sm">
              <summary className="cursor-pointer px-5 py-4 text-sm font-medium text-zinc-500 hover:text-zinc-700">
                Raw JSON output
              </summary>
              <pre className="px-5 pb-5 text-xs text-zinc-600 overflow-auto whitespace-pre-wrap">
                {JSON.stringify(result.output, null, 2)}
              </pre>
            </details>
          </div>

          {/* Chat sidebar */}
          <div className="lg:sticky lg:top-[73px] h-[calc(100vh-100px)]">
            <ChatPanel result={result} />
          </div>

        </div>
      </div>
    </main>
  );
}
