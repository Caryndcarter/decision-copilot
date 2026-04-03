"use client";

import { useEffect, useState, Suspense, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { DecisionRunResult, Posture, RunVariant, DecisionBrief } from "@/types/decision";
import { ResultContent, type ResultContentHandle } from "../result-content";
import { ClarificationForm, type ClarificationAnswersMap } from "../clarification-form";
import { ResultChat } from "../result-chat";
import { CollapsibleBlock } from "../collapsible-block";
import { ResearchMarkdown, ResearchMarkdownInline } from "../research-markdown";
import { isMeaningfulResearchText, researchCompletionNavLines } from "@/lib/research-structured-response";
import { runHeadline, runPostureLabel, runShortChromeLabel } from "@/lib/run-display-name";

const RUN_RESULT_KEY = "decisionRunResult";

const POSTURES: Posture[] = ["explore", "pressure_test", "surface_risks", "generate_alternatives"];

function RunWithDifferentAIButton({
  result,
  onRerun,
}: {
  result: DecisionRunResult;
  onRerun: (newRunId: string) => void;
}) {
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const otherProvider = result.llm_provider === "anthropic" ? "openai" : "anthropic";
  const otherLabel = otherProvider === "anthropic" ? "Anthropic" : "OpenAI";

  async function handleRerun() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/decision/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "rerun_provider", run_id: result.run_id, llm_provider: otherProvider }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to run");
        return;
      }
      setShowModal(false);
      onRerun((data as DecisionRunResult).run_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
      >
        Run with different AI
      </button>
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/50" aria-hidden onClick={() => !submitting && setShowModal(false)} />
          <div className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Run with different AI</h2>
            <p className="mt-1 text-sm text-slate-600">
              Re-run the same analysis (same posture and clarifications) using {otherLabel} instead of{" "}
              {result.llm_provider === "anthropic" ? "Anthropic" : "OpenAI"}.
            </p>
            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => !submitting && setShowModal(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRerun}
                disabled={submitting}
                className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {submitting ? "Running…" : `Run with ${otherLabel}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function RunResultContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [result, setResult] = useState<DecisionRunResult | null>(null);
  const [rawJson, setRawJson] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [otherRuns, setOtherRuns] = useState<DecisionRunResult[]>([]);
  const [postureDropdownOpen, setPostureDropdownOpen] = useState(false);
  const [showRerunModal, setShowRerunModal] = useState(false);
  const [rerunPosture, setRerunPosture] = useState<Posture>("explore");
  const [rerunLeaningDirection, setRerunLeaningDirection] = useState("");
  const [rerunSubmitting, setRerunSubmitting] = useState(false);
  const [rerunError, setRerunError] = useState<string | null>(null);
  const [rerunAllProviders, setRerunAllProviders] = useState(false);
  const [configuredProviders, setConfiguredProviders] = useState<string[]>([]);
  const [canSwitchProvider, setCanSwitchProvider] = useState(false);
  const [researchOpen, setResearchOpen] = useState(true);
  const [activeVariantId, setActiveVariantId] = useState<string | null>(null);
  const [creatingVariant, setCreatingVariant] = useState(false);
  const [initialChatMessage, setInitialChatMessage] = useState<{ role: "assistant"; content: string } | null>(null);
  const [reflectCalled, setReflectCalled] = useState(false);
  const [requestedSuggestion, setRequestedSuggestion] = useState<string | null>(null);
  const [requestingSuggestion, setRequestingSuggestion] = useState(false);
  const [currentBrief, setCurrentBrief] = useState<DecisionBrief | null>(null);
  const resultContentRef = useRef<ResultContentHandle>(null);

  useEffect(() => {
    fetch("/api/decision/providers")
      .then((res) => res.json())
      .then((data: { providers?: string[] }) => {
        const list = Array.isArray(data?.providers) ? data.providers : [];
        setConfiguredProviders(list);
        setCanSwitchProvider(list.includes("openai") && list.includes("anthropic"));
      })
      .catch(() => {
        setConfiguredProviders([]);
        setCanSwitchProvider(false);
      });
  }, []);

  useEffect(() => {
    const run_id = searchParams.get("run_id");
    if (run_id?.trim()) {
      setLoadError(null);
      fetch(`/api/decision/run?run_id=${encodeURIComponent(run_id.trim())}`)
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) {
            setLoadError(data.error || "Failed to load run");
            setMissing(true);
            return;
          }
          setResult(data as DecisionRunResult);
          setRawJson(JSON.stringify(data, null, 2));
          if (typeof window !== "undefined") {
            sessionStorage.setItem(RUN_RESULT_KEY, JSON.stringify(data));
          }
        })
        .catch(() => {
          setLoadError("Failed to load run");
          setMissing(true);
        });
      return;
    }
    if (typeof window === "undefined") return;
    const raw = sessionStorage.getItem(RUN_RESULT_KEY);
    if (!raw) {
      setMissing(true);
      return;
    }
    try {
      const data = JSON.parse(raw) as DecisionRunResult;
      setResult(data);
      setRawJson(JSON.stringify(data, null, 2));
    } catch {
      setMissing(true);
    }
  }, [searchParams]);

  // Refetch when run_id changes so dropdown stays in sync (e.g. after navigating from chat)
  useEffect(() => {
    if (!result?.decision_id) return;
    fetch(`/api/decision/run?decision_id=${encodeURIComponent(result.decision_id)}`)
      .then(async (res) => {
        const data = await res.json();
        if (res.ok && Array.isArray(data.runs)) setOtherRuns(data.runs);
        else setOtherRuns([]);
      })
      .catch(() => setOtherRuns([]));
  }, [result?.decision_id, result?.run_id]);

  useEffect(() => {
    if (showRerunModal && result) {
      const posturesRun = new Set((otherRuns.length > 0 ? otherRuns : [result]).map((r) => r.intake.posture));
      const available = POSTURES.filter((p) => !posturesRun.has(p));
      if (available[0]) setRerunPosture(available[0]);
      setRerunLeaningDirection("");
      setRerunError(null);
      setRerunAllProviders(false);
    }
  }, [showRerunModal, result?.intake.posture, otherRuns]);

  // Call reflect endpoint when run is finished to get potential format suggestions
  useEffect(() => {
    const finished =
      result?.status === "complete" ||
      result?.status === "pending_brief" ||
      ((result?.lens_outputs?.length ?? 0) > 0 && !result?.clarification_needed && result?.status !== "awaiting_clarification" && result?.status !== "processing_initial" && result?.status !== "processing_clarification");
    if (!result?.run_id || !finished || reflectCalled) return;
    // Don't call reflect if variants already exist
    if (result.variants?.length) return;

    setReflectCalled(true);
    fetch("/api/decision/run/reflect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: result.run_id }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (data.suggestion) {
          // Format as a suggestion message the LLM would send
          setInitialChatMessage({
            role: "assistant",
            content: `I've reviewed your analysis and have a suggestion:\n\n[SUGGEST_FORMAT: ${data.suggestion}]`,
          });
        }
      })
      .catch(() => {
        // Silently fail - reflect is optional
      });
  }, [result?.run_id, result?.status, result?.variants?.length, reflectCalled]);

  // Reset reflect state when run changes
  useEffect(() => {
    setReflectCalled(false);
    setInitialChatMessage(null);
    setActiveVariantId(null);
  }, [result?.run_id]);

  async function requestSuggestion() {
    if (!result?.run_id || !runIsFinished) return;
    setRequestingSuggestion(true);
    setRequestedSuggestion(null);
    try {
      const res = await fetch("/api/decision/run/reflect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ run_id: result.run_id }),
      });
      const data = await res.json();
      if (data.suggestion) setRequestedSuggestion(data.suggestion);
      else setRequestedSuggestion(""); // empty means "no suggestion" (show a message)
    } catch {
      setRequestedSuggestion("");
    } finally {
      setRequestingSuggestion(false);
    }
  }

  // When switching between base and variant view, sync currentBrief so the chat sees the right brief (and later edits via onBriefChange)
  useEffect(() => {
    if (!result) return;
    if (activeVariantId) {
      const variant = result.variants?.find((v) => v.variant_id === activeVariantId);
      setCurrentBrief(variant?.decision_brief ? { ...variant.decision_brief } : null);
    } else {
      setCurrentBrief(result.decision_brief ? { ...result.decision_brief } : null);
    }
  }, [activeVariantId]); // Intentionally only when view switches; result/activeVariant read from closure

  const handleUpdatedResult = (updated: DecisionRunResult) => {
    setResult(updated);
    setRawJson(JSON.stringify(updated, null, 2));
    if (typeof window !== "undefined") {
      sessionStorage.setItem(RUN_RESULT_KEY, JSON.stringify(updated));
    }
  };

  // Handle variant creation from chat suggestion
  async function handleCreateVariant(formatInstruction: string) {
    if (!result?.run_id || creatingVariant) return;
    setCreatingVariant(true);
    try {
      const res = await fetch("/api/decision/run/variant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ run_id: result.run_id, format_instruction: formatInstruction }),
      });
      const data = await res.json();
      if (!res.ok) {
        console.error("Failed to create variant:", data.error);
        return;
      }
      // Update result with new variant
      handleUpdatedResult(data.run as DecisionRunResult);
      // Switch to the new variant
      setActiveVariantId(data.variant_id);
    } catch (err) {
      console.error("Failed to create variant:", err);
    } finally {
      setCreatingVariant(false);
    }
  }

  // Get the active variant data if viewing a variant
  const activeVariant = activeVariantId
    ? result?.variants?.find((v) => v.variant_id === activeVariantId)
    : null;

  if (missing) {
    return (
      <main className="min-h-screen bg-slate-50">
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm">
          <div className="mx-auto max-w-3xl px-6 py-4">
            <h1 className="text-xl font-semibold text-slate-900">Decision analysis</h1>
          </div>
        </header>
        <div className="mx-auto max-w-2xl px-6 py-12">
          <p className="mt-4 text-slate-600">
            {loadError ?? "No run result in this session. Start from the intake form."}
          </p>
          <p className="mt-6">
            <Link href="/intake" className="text-sky-600 underline hover:text-sky-700">
              Go to intake →
            </Link>
          </p>
        </div>
      </main>
    );
  }

  if (result === null) {
    return (
      <main className="min-h-screen bg-slate-50">
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm">
          <div className="mx-auto max-w-3xl px-6 py-4">
            <h1 className="text-xl font-semibold text-slate-900">Decision analysis</h1>
          </div>
        </header>
        <div className="mx-auto max-w-2xl px-6 py-12">
          <p className="text-slate-600">Loading…</p>
        </div>
      </main>
    );
  }

  const runsList = otherRuns.length > 0 ? otherRuns : [result];
  const hasCurrent = result && runsList.some((r) => r.run_id === result.run_id);
  const runsForDropdown = hasCurrent ? runsList : result ? [result, ...runsList] : runsList;
  const currentRunLabel = runShortChromeLabel(result);
  const posturesAlreadyRun = new Set(runsForDropdown.map((r) => r.intake.posture));
  const availablePostures = POSTURES.filter((p) => !posturesAlreadyRun.has(p));

  // Show "Suggest a variant" when run is finished (by status or by having results and not awaiting clarification)
  const runIsFinished =
    result.status === "complete" ||
    result.status === "pending_brief" ||
    ((result.lens_outputs?.length ?? 0) > 0 && !result.clarification_needed && result.status !== "awaiting_clarification" && result.status !== "processing_initial" && result.status !== "processing_clarification");

  async function handleRerunPosture() {
    if (!result) return;
    if (rerunPosture === "pressure_test" && !rerunLeaningDirection.trim()) {
      setRerunError("Leaning direction is required for Pressure test");
      return;
    }
    setRerunError(null);
    setRerunSubmitting(true);
    try {
      const res = await fetch("/api/decision/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "rerun_posture",
          run_id: result.run_id,
          posture: rerunPosture,
          ...(rerunPosture === "pressure_test" && { leaning_direction: rerunLeaningDirection.trim() }),
          ...(rerunAllProviders ? { llm_provider: "all" } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRerunError(data.error || "Failed to run");
        return;
      }
      setShowRerunModal(false);
      setRerunLeaningDirection("");
      setRerunAllProviders(false);
      const multi = data as { runs?: DecisionRunResult[]; primary_run_id?: string };
      if (multi.runs && multi.primary_run_id && typeof window !== "undefined") {
        sessionStorage.setItem(RUN_RESULT_KEY, JSON.stringify(multi.runs[0]));
        router.push(`/run/chat?run_id=${multi.primary_run_id}`);
        return;
      }
      router.push(`/run/chat?run_id=${(data as DecisionRunResult).run_id}`);
    } catch (err) {
      setRerunError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setRerunSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm print:static print:shadow-none print:border-none">
        <div className="mx-auto max-w-3xl px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-xl font-semibold text-slate-900">
            Decision analysis{" "}
            <span className="font-medium text-slate-600">— {currentRunLabel}</span>
          </h1>
          <div className="flex items-center gap-3 flex-wrap print:hidden">
            <div className="relative">
              <button
                type="button"
                onClick={() => setPostureDropdownOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
                aria-expanded={postureDropdownOpen}
                aria-haspopup="listbox"
              >
                {currentRunLabel}
                <span className="text-slate-400">▾</span>
              </button>
              {postureDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-10" aria-hidden onClick={() => setPostureDropdownOpen(false)} />
                  <ul className="absolute left-0 top-full z-20 mt-1 min-w-[200px] rounded-md border border-slate-200 bg-white py-1 shadow-lg" role="listbox">
                    {runsForDropdown.map((r) => (
                      <li key={r.run_id}>
                        <Link
                          href={`/run/result?run_id=${r.run_id}`}
                          className={`block px-3 py-2 text-sm ${r.run_id === result.run_id ? "bg-sky-50 font-medium text-sky-800" : "text-slate-700 hover:bg-slate-50"}`}
                          onClick={() => setPostureDropdownOpen(false)}
                        >
                          {runShortChromeLabel(r)}
                          {r.run_id === result.run_id && " (current)"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <Link
              href={`/run/chat${result.run_id ? `?run_id=${result.run_id}` : ""}`}
              className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
            >
              Chat view
            </Link>
            <button
              type="button"
              onClick={() => {
                const prev = document.title;
                const briefTitle = result.decision_brief?.title?.trim();
                const raw = (briefTitle && briefTitle !== "Decision brief")
                  ? briefTitle
                  : (result.decision_title?.trim() || runHeadline(result));
                document.title = `Decision Brief – ${raw}`;
                window.addEventListener("afterprint", () => { document.title = prev; }, { once: true });
                window.print();
              }}
              className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
            >
              Download PDF
            </button>
            <Link
              href="/intake"
              className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
            >
              New intake
            </Link>
          </div>
        </div>
      </header>

      {showRerunModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/50" aria-hidden onClick={() => !rerunSubmitting && setShowRerunModal(false)} />
          <div className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Run with different posture</h2>
            <p className="mt-1 text-sm text-slate-600">
              Re-run the same analysis (same situation, constraints, and your clarification answers) with a different posture.
            </p>
            <div className="mt-4 space-y-4">
              {availablePostures.length === 0 ? (
                <p className="text-sm text-slate-600">You&apos;ve already run all postures for this decision. Use the dropdown above to switch between them.</p>
              ) : (
              <div>
                <label htmlFor="rerun-posture-result" className="block text-sm font-medium text-slate-700">Posture</label>
                <select
                  id="rerun-posture-result"
                  value={availablePostures.includes(rerunPosture) ? rerunPosture : availablePostures[0]}
                  onChange={(e) => setRerunPosture(e.target.value as Posture)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                >
                  {availablePostures.map((p) => (
                    <option key={p} value={p}>{runPostureLabel(p)}</option>
                  ))}
                </select>
              </div>
              )}
              {rerunPosture === "pressure_test" && availablePostures.length > 0 && (
                <div>
                  <label htmlFor="rerun-leaning-result" className="block text-sm font-medium text-slate-700">Leaning toward</label>
                  <input
                    id="rerun-leaning-result"
                    type="text"
                    value={rerunLeaningDirection}
                    onChange={(e) => setRerunLeaningDirection(e.target.value)}
                    placeholder="e.g. Option A"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-800 placeholder-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              )}
              {configuredProviders.length >= 2 && availablePostures.length > 0 && (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={rerunAllProviders}
                    onChange={(e) => setRerunAllProviders(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <span>
                    <span className="font-medium">All providers (simultaneous)</span>
                    <span className="mt-0.5 block text-xs font-normal text-slate-500">
                      Run OpenAI, Anthropic, and Google Gemini in parallel for this posture—same as on the intake form.
                    </span>
                  </span>
                </label>
              )}
              {rerunError && <p className="text-sm text-red-600">{rerunError}</p>}
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => !rerunSubmitting && setShowRerunModal(false)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRerunPosture}
                disabled={rerunSubmitting || availablePostures.length === 0 || (rerunPosture === "pressure_test" && !rerunLeaningDirection.trim())}
                className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {rerunSubmitting ? "Running…" : rerunAllProviders ? "Run all providers" : "Run analysis"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-3xl px-6 py-8">
        {result.variants && result.variants.length > 0 && (
          <div className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Analysis versions</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveVariantId(null)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  activeVariantId === null
                    ? "bg-sky-600 text-white"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                Base analysis
              </button>
              {result.variants.map((v) => (
                <button
                  key={v.variant_id}
                  type="button"
                  onClick={() => setActiveVariantId(v.variant_id)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    activeVariantId === v.variant_id
                      ? "bg-sky-600 text-white"
                      : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {activeVariant && (
              <p className="mt-2 text-xs text-slate-500">
                Created {new Date(activeVariant.created_at).toLocaleString()}
              </p>
            )}
          </div>
        )}

        {activeVariant ? (
          <ResultContent
            ref={resultContentRef}
            result={{
              ...result,
              lens_outputs: activeVariant.lens_outputs,
              decision_brief: activeVariant.decision_brief,
            }}
            variantId={activeVariant.variant_id}
            onRunUpdate={handleUpdatedResult}
            onBriefChange={setCurrentBrief}
            onExpandAll={() => setResearchOpen(true)}
            onCollapseAll={() => setResearchOpen(false)}
            onJumpToResearch={
              (result.research_completions ?? []).length > 0
                ? () => {
                    setResearchOpen(true);
                    setTimeout(() => {
                      document
                        .getElementById("brief-research-section")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 50);
                  }
                : undefined
            }
          />
        ) : (
          <ResultContent
            ref={resultContentRef}
            result={result}
            onRunUpdate={(updated) => {
              setResult(updated);
              setRawJson(JSON.stringify(updated, null, 2));
              if (typeof window !== "undefined") {
                sessionStorage.setItem(RUN_RESULT_KEY, JSON.stringify(updated));
              }
            }}
            onBriefChange={setCurrentBrief}
            onExpandAll={() => setResearchOpen(true)}
            onCollapseAll={() => setResearchOpen(false)}
            onJumpToResearch={
              (result.research_completions ?? []).length > 0
                ? () => {
                    setResearchOpen(true);
                    setTimeout(() => {
                      document
                        .getElementById("brief-research-section")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 50);
                  }
                : undefined
            }
          />
        )}

        <div className="print:hidden">
          {result.clarification_needed &&
            result.clarification_questions &&
            result.clarification_questions.length > 0 && (
              <ClarificationForm result={result} onUpdatedResult={handleUpdatedResult} />
            )}
        </div>

        {runIsFinished && (
          <>
            <CollapsibleBlock
              id="result-suggest-variant"
              title="Suggest a variant"
              subtitle="Ask the AI for an extra brief section—timeline, cost breakdown, comparison matrix, and similar. Use the variant switcher in the header to view variants once created."
              defaultOpen
              className="mb-4 border-sky-200 bg-white"
              bodyClassName="space-y-3 px-3 py-4"
            >
              {requestingSuggestion ? (
                <div className="flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50/80 px-3 py-2.5 text-sm text-sky-800">
                  <span
                    className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-sky-500 border-t-transparent"
                    aria-hidden
                  />
                  <span>Thinking…</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={requestSuggestion}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1"
                >
                  Suggest a variant
                </button>
              )}
              {requestedSuggestion !== null && requestedSuggestion !== undefined && (
                <div className="border-t border-slate-200 pt-3">
                  {requestedSuggestion === "" ? (
                    <p className="text-sm text-slate-600">The AI didn&apos;t suggest an addition for this analysis.</p>
                  ) : (
                    <>
                      <p className="text-sm font-medium text-slate-700">Suggested addition:</p>
                      <p className="mt-1 text-sm text-slate-800">{requestedSuggestion}</p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            handleCreateVariant(requestedSuggestion);
                            setRequestedSuggestion(null);
                          }}
                          disabled={creatingVariant}
                          className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                        >
                          {creatingVariant ? "Creating…" : "Create this variant"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRequestedSuggestion(null)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Dismiss
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </CollapsibleBlock>
            <ResultChat
              runId={result.run_id}
              initialMessages={initialChatMessage ? [initialChatMessage] : undefined}
              clarificationContext={
                result.clarification_questions?.length && result.clarifications?.length
                  ? (() => {
                      const last = result.clarifications[result.clarifications.length - 1];
                      const answers: ClarificationAnswersMap = {};
                      for (const a of last.answers ?? []) {
                        answers[`${a.lens}-${a.question_id}`] = a.answer;
                      }
                      return Object.keys(answers).length > 0
                        ? { questions: result.clarification_questions, answers }
                        : undefined;
                    })()
                  : undefined
              }
              onAcceptFormatSuggestion={handleCreateVariant}
              creatingVariant={creatingVariant}
              variantId={activeVariantId ?? undefined}
              decisionBrief={currentBrief ?? undefined}
              getBriefForChat={() => resultContentRef.current?.getCurrentBrief() ?? currentBrief ?? undefined}
            />
          </>
        )}

        {(result.research_completions ?? []).length > 0 && (
          <div className="mt-8">
            <CollapsibleBlock
              id="brief-research-section"
              title="Research"
              open={researchOpen}
              onOpenChange={setResearchOpen}
              className="border-violet-200 bg-white"
              bodyClassName="space-y-5 px-5 pb-5 pt-3"
            >
              {(result.research_completions ?? []).map((rc) => {
                const { primary, secondary } = researchCompletionNavLines(rc);
                const sectionsWithBody = (rc.sections ?? []).filter((s) => isMeaningfulResearchText(s.body));
                const hasMain = Boolean(rc.main_answer && isMeaningfulResearchText(rc.main_answer));
                return (
                  <div key={rc.research_id} className="rounded-md border border-violet-100 bg-slate-50/60 p-4">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-slate-800">{primary}</p>
                      {secondary ? <p className="mt-0.5 text-xs text-slate-500">{secondary}</p> : null}
                    </div>
                    <div className="space-y-4">
                      {hasMain && <ResearchMarkdown source={rc.main_answer!} />}
                      {sectionsWithBody.map((s, j) => (
                        <section key={j}>
                          <h4 className="text-sm font-semibold text-slate-900">
                            <ResearchMarkdownInline source={s.heading} />
                          </h4>
                          <div className="mt-1.5">
                            <ResearchMarkdown source={s.body} />
                          </div>
                        </section>
                      ))}
                      {!hasMain && sectionsWithBody.length === 0 && (
                        <p className="text-sm text-slate-500">No content stored for this research task.</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </CollapsibleBlock>
          </div>
        )}

        <div className="mt-8 print:hidden">
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="text-sm text-slate-500 underline hover:text-slate-700"
          >
            {showRaw ? "Hide raw JSON" : "View raw JSON"}
          </button>
          {showRaw && rawJson && (
            <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600">
              {rawJson}
            </pre>
          )}
        </div>
      </div>
    </main>
  );
}

export default function RunResultPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50">
          <div className="mx-auto max-w-2xl px-6 py-12">
            <p className="text-slate-600">Loading…</p>
          </div>
        </main>
      }
    >
      <RunResultContent />
    </Suspense>
  );
}
