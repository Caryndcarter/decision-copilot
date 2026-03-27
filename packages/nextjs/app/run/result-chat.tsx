"use client";

import {
  useState,
  useRef,
  useEffect,
  useImperativeHandle,
  forwardRef,
} from "react";
import type { LensQuestion, ProviderSynthesis, ResearchCompletion } from "@/types/decision";
import type { ClarificationAnswersMap } from "./clarification-form";
import { ResearchMarkdown } from "./research-markdown";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Set for research-starter turns; full text is in Research output on the left */
  research_completion_id?: string;
}

const CHAT_STORAGE_PREFIX = "decisionRunChat_";

function getStoredChat(runId: string): ChatMessage[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CHAT_STORAGE_PREFIX + runId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function setStoredChat(runId: string, messages: ChatMessage[]) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CHAT_STORAGE_PREFIX + runId, JSON.stringify(messages));
  } catch {
    // ignore
  }
}

/** Tag for the next send when user picked a research starter (controlled by parent). */
export interface ResearchStarterTag {
  label: string;
  groupTitle: string;
}

export interface ResultChatHandle {
  prefillInput: (text: string) => void;
}

export interface ResultChatProps {
  runId: string;
  className?: string;
  /** Initial messages when run was loaded by run_id (from API); sessionStorage overrides when present */
  initialMessages?: ChatMessage[];
  /** Current clarification Q&A so the AI can answer about the questions and the user's (possibly edited) answers */
  clarificationContext?: { questions: LensQuestion[]; answers: ClarificationAnswersMap };
  /** Cross-provider synthesis to include in chat context */
  synthesis?: ProviderSynthesis | null;
  /** When user picked a demo starter; cleared after successful send or by parent */
  researchStarterTag?: ResearchStarterTag | null;
  onClearResearchStarterTag?: () => void;
  /** For disabling research starter buttons while a message is in flight */
  onLoadingChange?: (loading: boolean) => void;
  /** Called after a research starter exchange is saved on the run */
  onResearchCompletionsUpdated?: (completions: ResearchCompletion[]) => void;
  /** Scroll to Research output and focus the completion (research-starter chat replies) */
  onNavigateToResearch?: (researchCompletionId: string) => void;
}

export const ResultChat = forwardRef<ResultChatHandle, ResultChatProps>(function ResultChat(
  {
    runId,
    className = "",
    initialMessages,
    clarificationContext,
    synthesis,
    researchStarterTag = null,
    onClearResearchStarterTag,
    onLoadingChange,
    onResearchCompletionsUpdated,
    onNavigateToResearch,
  },
  ref
) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const stored = getStoredChat(runId);
    if (stored?.length) return stored;
    if (initialMessages?.length) return initialMessages;
    return [];
  });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    prefillInput: (text: string) => {
      setInput(text);
      inputRef.current?.focus();
    },
  }));

  useEffect(() => {
    const stored = getStoredChat(runId);
    if (stored?.length) {
      setMessages(stored);
      return;
    }
    if (initialMessages?.length) setMessages(initialMessages);
    else setMessages([]);
  }, [runId, initialMessages]);

  useEffect(() => {
    setStoredChat(runId, messages);
  }, [runId, messages]);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  function researchLabelFromInput(text: string): string {
    const line = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? text;
    const t = line.trim();
    return t.length <= 100 ? t : `${t.slice(0, 97)}…`;
  }

  async function handleSend(explicitResearch: boolean) {
    const text = input.trim();
    if (!text || loading) return;

    setInput("");
    setError(null);
    const userMessage: ChatMessage = { role: "user", content: text };
    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);

    const tag = researchStarterTag;
    /** Demo starter always wins. Otherwise explicit Research button forces the research pipeline. */
    const researchStarter = tag
      ? { label: tag.label, group_title: tag.groupTitle }
      : explicitResearch
        ? { label: researchLabelFromInput(text), group_title: "Chat — research" }
        : undefined;

    try {
      const body: {
        run_id: string;
        messages: ChatMessage[];
        newMessage: string;
        clarification_questions?: LensQuestion[];
        clarification_answers?: ClarificationAnswersMap;
        synthesis?: ProviderSynthesis;
        research_starter?: { label: string; group_title?: string };
      } = {
        run_id: runId,
        messages: messages,
        newMessage: text,
      };
      if (clarificationContext?.questions?.length && clarificationContext.answers && Object.keys(clarificationContext.answers).length > 0) {
        body.clarification_questions = clarificationContext.questions;
        body.clarification_answers = clarificationContext.answers;
      }
      if (synthesis) body.synthesis = synthesis;
      if (researchStarter) body.research_starter = researchStarter;
      const res = await fetch("/api/decision/run/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || `Request failed (${res.status})`);
        setMessages((prev) => prev.slice(0, -1));
        return;
      }

      if (tag) {
        onClearResearchStarterTag?.();
      }
      if (Array.isArray(data.research_completions)) {
        onResearchCompletionsUpdated?.(data.research_completions as ResearchCompletion[]);
      }

      const assistantMsg: ChatMessage = { role: "assistant", content: data.content };
      if (typeof data.research_completion_id === "string" && data.research_completion_id.trim()) {
        assistantMsg.research_completion_id = data.research_completion_id.trim();
      }
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void handleSend(false);
  }

  return (
    <div className={`rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden ${className}`}>
      <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">Chat</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          <span className="font-medium text-slate-600">Send</span> for normal Q&amp;A—we still auto-detect many desk-research questions.
          <span className="font-medium text-slate-600"> Research</span> forces a longer investigative answer (structured format, saved under Research output).
        </p>
      </div>

      <div
        id="run-chat-messages"
        ref={messagesContainerRef}
        className="max-h-[420px] min-h-[200px] overflow-y-auto p-4"
      >
        {messages.length === 0 && !loading && (
          <p className="text-sm text-slate-500">
            Use <span className="font-medium">Send</span> for quick questions, or <span className="font-medium">Research</span> when you want depth, sources to look up, and a full write-up on the left. Starters above pre-fill examples.
          </p>
        )}
        <div className="space-y-4">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                  m.role === "user"
                    ? "bg-sky-600 text-white"
                    : "bg-slate-100 text-slate-800"
                }`}
              >
                {m.role === "assistant" ? (
                  <div className="min-w-0 text-slate-800">
                    <ResearchMarkdown source={m.content} />
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap">{m.content}</p>
                )}
                {m.role === "assistant" && m.research_completion_id ? (
                  <p className="mt-2 border-t border-slate-200/90 pt-2 text-xs leading-snug text-slate-600">
                    {onNavigateToResearch ? (
                      <button
                        type="button"
                        className="font-medium text-violet-800 underline decoration-violet-300 underline-offset-2 hover:text-violet-950"
                        onClick={() => onNavigateToResearch(m.research_completion_id!)}
                      >
                        Open full answer in Research output
                      </button>
                    ) : (
                      <a
                        href="#research-output-panel"
                        className="font-medium text-violet-800 underline decoration-violet-300 underline-offset-2 hover:text-violet-950"
                      >
                        Open Research output
                      </a>
                    )}
                    <span className="text-slate-500"> — the structured write-up is on the left, below your analysis.</span>
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        {loading && (
          <div className="mt-4 flex justify-start">
            <div className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">
              <span
                className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-transparent"
                aria-hidden
              />
              <span className="ml-2">Thinking…</span>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-slate-200 p-4">
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type a question… Use Send for Q&amp;A, or Research for a full investigative answer (search ideas, links to verify, structured sections)."
            disabled={loading}
            rows={3}
            className="min-h-[5rem] flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-60"
            aria-label="Message for chat"
          />
          <div className="flex w-full shrink-0 flex-col gap-2 sm:mb-0.5 sm:w-auto sm:min-w-[7.5rem]">
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 disabled:opacity-60"
            >
              Send
            </button>
            <button
              type="button"
              disabled={loading || !input.trim()}
              title="Longer answer with research-style format; full write-up appears in Research output (suggested sources and queries—no live web browsing)."
              onClick={() => void handleSend(true)}
              className="rounded-lg border-2 border-indigo-400 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-900 shadow-sm hover:bg-indigo-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60"
            >
              Research
            </button>
          </div>
        </div>
      </form>
    </div>
  );
});
