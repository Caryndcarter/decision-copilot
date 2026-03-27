"use client";

import { useState, useRef, useEffect } from "react";
import type { DemoScenarioId, LensQuestion, ProviderSynthesis, ResearchCompletion } from "@/types/decision";
import type { ClarificationAnswersMap } from "./clarification-form";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Set for research-starter turns; full text is in Research output on the left */
  research_completion_id?: string;
}

const CHAT_STORAGE_PREFIX = "decisionRunChat_";

type ResearchStarterGroup = {
  scenarioId?: DemoScenarioId;
  title: string;
  items: { label: string; prompt: string }[];
};

/** Preset research-style prompts keyed to intake demo scenario ids. UI only: fills the input; user sends manually. */
const SCENARIO_RESEARCH_GROUPS: ResearchStarterGroup[] = [
  {
    scenarioId: "slack-to-teams",
    title: "Slack → Teams–style migration",
    items: [
      {
        label: "Pricing & bundles",
        prompt:
          "Compare current Slack Business+ / Enterprise list pricing vs Microsoft 365 bundles that include Teams for a company of roughly 85 people. Note what’s list vs negotiated where possible, and include links to official pricing or trustworthy summaries.",
      },
      {
        label: "Integrations parity",
        prompt:
          "For engineering workflows (e.g. GitHub, PagerDuty, CI notifications), what are common Teams equivalents or migration paths people use? Link Microsoft, vendor, or widely cited setup guides—not just opinions.",
      },
      {
        label: "Migration playbooks",
        prompt:
          "Find 2–3 public case studies, Microsoft/partner guides, or engineering blog posts about Slack-to-Teams migration for engineering-heavy organizations. Link each source and summarize realistic timelines and what went wrong.",
      },
    ],
  },
  {
    scenarioId: "vp-sales-underperforming",
    title: "Sales leadership / performance",
    items: [
      {
        label: "Benchmarks & signals",
        prompt:
          "What do credible business or management sources say about timelines and signals when a board or CEO is deciding between coaching a VP Sales vs making a leadership change? Cite 2–3 linked sources.",
      },
      {
        label: "Sales ops patterns",
        prompt:
          "Find examples or frameworks for adding sales ops / revops under a struggling VP vs running it in parallel. Link reputable articles (e.g. major publishers, analysts, or well-known operators), not generic advice without citations.",
      },
    ],
  },
  {
    scenarioId: "vercel-to-aws",
    title: "Vercel → AWS–style hosting",
    items: [
      {
        label: "Cost models",
        prompt:
          "Surface public comparisons or engineer-written breakdowns of Vercel-style hosting vs CloudFront + ECS/Fargate (or similar) at comparable traffic. Link AWS pricing docs, Vercel pricing pages, or detailed posts with numbers.",
      },
      {
        label: "Previews, images, edge",
        prompt:
          "What do AWS, Next.js, or community guides recommend for replacing Vercel preview deployments, image optimization, and edge-style behavior? Link official docs or migration writeups worth reading.",
      },
    ],
  },
];

const GENERIC_RESEARCH_GROUP: ResearchStarterGroup = {
  title: "Generic",
  items: [
    {
      label: "Stress-test assumptions",
      prompt:
        "List the three biggest hidden assumptions in our decision context. For each, suggest one specific web search (exact query) and what kind of source would count as strong evidence. (You can answer from the analysis only—no live search required yet.)",
    },
  ],
};

function researchStarterGroupsForRun(demoScenarioId?: DemoScenarioId | null): ResearchStarterGroup[] {
  if (!demoScenarioId) {
    return [...SCENARIO_RESEARCH_GROUPS, GENERIC_RESEARCH_GROUP];
  }
  const match = SCENARIO_RESEARCH_GROUPS.find((g) => g.scenarioId === demoScenarioId);
  if (!match) {
    return [...SCENARIO_RESEARCH_GROUPS, GENERIC_RESEARCH_GROUP];
  }
  return [match, GENERIC_RESEARCH_GROUP];
}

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

export interface ResultChatProps {
  runId: string;
  className?: string;
  /** When true, hide the "Ask about this analysis" header (e.g. inside a unified section) */
  hideHeader?: boolean;
  /** Initial messages when run was loaded by run_id (from API); sessionStorage overrides when present */
  initialMessages?: ChatMessage[];
  /** Current clarification Q&A so the AI can answer about the questions and the user's (possibly edited) answers */
  clarificationContext?: { questions: LensQuestion[]; answers: ClarificationAnswersMap };
  /** Cross-provider synthesis to include in chat context */
  synthesis?: ProviderSynthesis | null;
  /** When set (from intake demo button), only that scenario’s starters + generic are shown */
  demoScenarioId?: DemoScenarioId | null;
  /** Called after a research starter exchange is saved on the run */
  onResearchCompletionsUpdated?: (completions: ResearchCompletion[]) => void;
  /** Scroll to Research output and focus the completion (research-starter chat replies) */
  onNavigateToResearch?: (researchCompletionId: string) => void;
}

export function ResultChat({
  runId,
  className = "",
  hideHeader = false,
  initialMessages,
  clarificationContext,
  synthesis,
  demoScenarioId = null,
  onResearchCompletionsUpdated,
  onNavigateToResearch,
}: ResultChatProps) {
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
  /**
   * Like clarification demo quick-fill: clicking a starter pre-fills the box, but the user may edit freely.
   * While set, the next successful send is tagged with this starter (for the research log + output panel).
   * Cleared after that send, or when the user clears the tag or picks another starter.
   */
  const [activeStarter, setActiveStarter] = useState<{ label: string; groupTitle: string } | null>(null);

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
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    setInput("");
    setError(null);
    const userMessage: ChatMessage = { role: "user", content: text };
    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);

    const starterMeta = activeStarter;
    const researchStarter = starterMeta
      ? { label: starterMeta.label, group_title: starterMeta.groupTitle }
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

      if (starterMeta) {
        setActiveStarter(null);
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

  const researchGroups = researchStarterGroupsForRun(demoScenarioId);

  return (
    <div className={hideHeader ? className : `mt-8 ${className}`}>
      <div className={hideHeader ? "" : "rounded-lg border border-slate-200 bg-white shadow-sm"}>
        {!hideHeader && (
          <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Ask about this analysis
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Ask open-ended questions about the result; answers are based on your decision context and analysis.
            </p>
          </div>
        )}

        <div
          id="run-chat-messages"
          ref={messagesContainerRef}
          className="max-h-[420px] min-h-[200px] overflow-y-auto p-4"
        >
          {messages.length === 0 && !loading && (
            <p className="text-sm text-slate-500">
              Type a question below (e.g. &ldquo;What&apos;s the biggest risk?&rdquo; or &ldquo;How reversible is this?&rdquo;).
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
                  <p className="whitespace-pre-wrap">{m.content}</p>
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
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-transparent" aria-hidden />
                <span className="ml-2">Thinking…</span>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 p-4">
          <div className="rounded-lg border-2 border-dashed border-violet-300 bg-violet-50/50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-violet-200 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-violet-700">
                Demo
              </span>
              <p className="text-sm text-violet-700">Research starters — try a sample prompt</p>
            </div>
            <p className="mt-2 text-xs text-violet-600">
              {demoScenarioId
                ? "Like the clarification quick-fill: these pre-fill a research-style request below—you can edit or replace the text entirely before sending. Replies show a short summary here; the full answer opens from the link into Research output on the left."
                : "Pre-fill sample research requests below, or type your own. Tagged research replies summarize here; use the link to read the full structured answer in Research output (left). Use intake “Demo” to narrow which starters appear."}
            </p>
            {activeStarter && (
              <p className="mt-2 text-xs text-violet-800">
                <span className="font-medium">Tagged as:</span> {activeStarter.groupTitle} · {activeStarter.label}
                {" · "}
                <button
                  type="button"
                  className="font-medium underline decoration-violet-400 hover:text-violet-950"
                  onClick={() => setActiveStarter(null)}
                >
                  Clear tag (fully custom request)
                </button>
              </p>
            )}
            <div className="mt-4 space-y-4">
              {researchGroups.map((group) => (
                <div key={group.title}>
                  <p className="text-sm font-medium text-violet-800">{group.title}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {group.items.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          setActiveStarter({ label: item.label, groupTitle: group.title });
                          setInput(item.prompt);
                          inputRef.current?.focus();
                        }}
                        className="rounded-md border border-violet-300 bg-white px-3 py-1.5 text-left text-sm font-medium text-violet-700 hover:border-violet-400 hover:bg-violet-100 focus:outline-none focus:ring-2 focus:ring-violet-400 focus:ring-offset-1 disabled:opacity-50"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="border-t border-slate-200 p-4">
          {error && (
            <p className="mb-2 text-sm text-red-600">{error}</p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about the analysis, or enter a research-style request (demo buttons above pre-fill examples you can edit)…"
              disabled={loading}
              rows={3}
              className="min-h-[5rem] flex-1 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-60"
              aria-label="Question about the analysis"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="shrink-0 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 disabled:opacity-60 sm:mb-0.5"
            >
              Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
