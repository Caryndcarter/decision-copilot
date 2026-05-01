"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { DecisionBrief, DecisionRunResult } from "@/types/decision";
import { ClarificationAnswerEditor, type ClarificationAnswerEditorHandle } from "./clarification-answer-editor";
import { LensBoxEditor, type LensBoxEditorHandle } from "./lens-box-editor";
import { ResearchMarkdown } from "./research-markdown";

export interface UnifiedBriefEditorHandle {
  /** Full Unified Brief as currently shown in editors (for chat override). */
  getBrief(): DecisionBrief;
}

export interface UnifiedBriefEditorProps {
  runId: string;
  /** When this changes (new run or regenerated brief), editor state resets from `brief`. */
  briefRevision: string;
  brief: DecisionBrief;
  onRunUpdated: (run: DecisionRunResult) => void;
  className?: string;
}

const editorRootKey = (runId: string, brief: DecisionBrief) => `${runId}:${brief.generated_at ?? ""}`;

/**
 * When true, TipTap shows literal markers or broken layout — use GFM preview + raw editor instead.
 * Covers: tables/code/HTML, and common LLM markdown (**bold**, links, headings, inline code) TipTap does not parse.
 */
function needsRichMarkdown(source: string | undefined | null): boolean {
  if (source == null) return false;
  const s = source;
  if (!s.trim()) return false;

  if (s.includes("```")) return true;

  const pipeRows = s.split("\n").filter((line) => {
    const t = line.trim();
    return t.startsWith("|") && t.endsWith("|") && (t.match(/\|/g)?.length ?? 0) >= 2;
  });
  if (pipeRows.length >= 2) return true;

  if (/!\[[^\]]*\]\([^)]*\)/.test(s)) return true;

  if (/<\s*(table|svg|iframe|img|pre|canvas|video)\b/i.test(s)) return true;

  // `**label**`, `[text](url)`, `` `code` ``, ATX headings — models emit these; TipTap leaves them as plain text.
  if (/\*\*.+?\*\*/.test(s)) return true;
  if (/\[[^\]]+\]\([^)]+\)/.test(s)) return true;
  if (/`[^`\n]+`/.test(s)) return true;
  if (/^\s{0,3}#{1,6}\s/m.test(s)) return true;

  return false;
}

export const UnifiedBriefEditor = forwardRef<UnifiedBriefEditorHandle, UnifiedBriefEditorProps>(
  function UnifiedBriefEditor({ runId, briefRevision, brief, onRunUpdated, className = "" }, ref) {
    const [briefDraft, setBriefDraft] = useState<DecisionBrief>(brief);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    /** Only used when `needsRichMarkdown` for that field — raw markdown textarea vs GFM preview. */
    const [editSummaryMd, setEditSummaryMd] = useState(false);
    const [editRecommendationMd, setEditRecommendationMd] = useState(false);
    const [editKeyList, setEditKeyList] = useState(false);
    const [editNextList, setEditNextList] = useState(false);
    const [editCustomBodyIdx, setEditCustomBodyIdx] = useState<number | null>(null);

    const briefDraftRef = useRef(briefDraft);
    briefDraftRef.current = briefDraft;

    const titleRef = useRef<ClarificationAnswerEditorHandle>(null);
    const summaryRef = useRef<ClarificationAnswerEditorHandle>(null);
    const recommendationRef = useRef<ClarificationAnswerEditorHandle>(null);
    const keyConsiderationsRef = useRef<LensBoxEditorHandle>(null);
    const nextStepsRef = useRef<LensBoxEditorHandle>(null);

    // Only sync from server when the brief identity changes — not when `brief` gets a new object
    // reference from unrelated `persistRun` updates (e.g. chat), which was wiping edits and blocking saves.
    useEffect(() => {
      setBriefDraft(brief);
      setEditSummaryMd(false);
      setEditRecommendationMd(false);
      setEditKeyList(false);
      setEditNextList(false);
      setEditCustomBodyIdx(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `brief` omitted on purpose; see above
    }, [briefRevision]);

    const mergeFromRefs = useCallback((): DecisionBrief => {
      const d = briefDraftRef.current;
      const title = titleRef.current?.getValue() ?? d.title;
      return {
        ...d,
        title: title.trim() ? title : d.title,
        summary: needsRichMarkdown(d.summary)
          ? d.summary
          : (summaryRef.current?.getValue() ?? d.summary),
        recommendation: needsRichMarkdown(d.recommendation)
          ? d.recommendation
          : (recommendationRef.current?.getValue() ?? d.recommendation),
        key_considerations: keyConsiderationsRef.current?.getItems() ?? d.key_considerations ?? [],
        next_steps: nextStepsRef.current?.getItems() ?? d.next_steps ?? [],
        custom_sections: d.custom_sections ?? [],
      };
    }, []);

    useImperativeHandle(ref, () => ({ getBrief: () => mergeFromRefs() }), [mergeFromRefs]);

    const saveFullBrief = useCallback(async () => {
      const merged = mergeFromRefs();
      setSaveError(null);
      setSaving(true);
      try {
        const res = await fetch("/api/decision/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "update_best_of_worlds_brief",
            run_id: runId,
            decision_brief_best_of_worlds: merged,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setSaveError(typeof data.error === "string" ? data.error : "Failed to save");
          return;
        }
        setBriefDraft((data as DecisionRunResult).decision_brief_best_of_worlds ?? merged);
        onRunUpdated(data as DecisionRunResult);
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : "Failed to save");
      } finally {
        setSaving(false);
      }
    }, [mergeFromRefs, onRunUpdated, runId]);

    const scheduleSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scheduleSave = useCallback(() => {
      if (scheduleSaveRef.current) clearTimeout(scheduleSaveRef.current);
      scheduleSaveRef.current = setTimeout(() => {
        scheduleSaveRef.current = null;
        void saveFullBrief();
      }, 650);
    }, [saveFullBrief]);

    useEffect(() => {
      return () => {
        if (scheduleSaveRef.current) clearTimeout(scheduleSaveRef.current);
      };
    }, []);

    const rootKey = editorRootKey(runId, brief);

    const summaryRich = needsRichMarkdown(briefDraft.summary);
    const recommendationRich = needsRichMarkdown(briefDraft.recommendation);
    const keysRich = (briefDraft.key_considerations ?? []).some((item) => needsRichMarkdown(item));
    const nextRich = (briefDraft.next_steps ?? []).some((item) => needsRichMarkdown(item));

    return (
      <div className={`space-y-6 ${className}`.trim()}>
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <p className="text-xs text-zinc-500">
            Edits save automatically. Chat uses your latest text when you send a message. Sections with tables, code
            blocks, or embedded HTML show a markdown preview and an optional raw editor.
          </p>
          {saving ? <span className="text-xs font-medium text-indigo-600">Saving…</span> : null}
        </div>
        {saveError ? <p className="text-sm text-red-600 print:hidden">{saveError}</p> : null}

        <div className="min-w-0">
          <ClarificationAnswerEditor
            ref={titleRef}
            editorKey={`${rootKey}.title`}
            value={briefDraft.title || "Decision brief"}
            onChange={(v) => {
              setBriefDraft((b) => ({ ...b, title: v || b.title }));
              scheduleSave();
            }}
            variant="inline"
            className="text-xl font-semibold text-zinc-900"
          />
        </div>

        <section>
          {summaryRich ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Summary</h3>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 shadow-sm hover:bg-zinc-50 print:hidden"
                  onClick={() => setEditSummaryMd((v) => !v)}
                >
                  {editSummaryMd ? "Preview" : "Edit markdown"}
                </button>
              </div>
              {editSummaryMd ? (
                <textarea
                  aria-label="Summary markdown"
                  className="mt-2 min-h-[12rem] w-full resize-y rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm text-zinc-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  value={briefDraft.summary ?? ""}
                  onChange={(e) => {
                    setBriefDraft((b) => ({ ...b, summary: e.target.value }));
                    scheduleSave();
                  }}
                />
              ) : briefDraft.summary?.trim() ? (
                <div className="mt-2 min-w-0">
                  <ResearchMarkdown source={briefDraft.summary} />
                </div>
              ) : (
                <p className="mt-2 text-sm text-zinc-400">No summary yet.</p>
              )}
            </>
          ) : (
            <>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Summary</h3>
              <ClarificationAnswerEditor
                ref={summaryRef}
                editorKey={`${rootKey}.summary`}
                value={briefDraft.summary ?? ""}
                onChange={(v) => {
                  setBriefDraft((b) => ({ ...b, summary: v }));
                  scheduleSave();
                }}
                variant="inline"
                className="mt-2"
              />
            </>
          )}
        </section>

        <section>
          {recommendationRich ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Recommendation</h3>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 shadow-sm hover:bg-zinc-50 print:hidden"
                  onClick={() => setEditRecommendationMd((v) => !v)}
                >
                  {editRecommendationMd ? "Preview" : "Edit markdown"}
                </button>
              </div>
              {editRecommendationMd ? (
                <textarea
                  aria-label="Recommendation markdown"
                  className="mt-2 min-h-[12rem] w-full resize-y rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm text-zinc-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  value={briefDraft.recommendation ?? ""}
                  onChange={(e) => {
                    setBriefDraft((b) => ({ ...b, recommendation: e.target.value }));
                    scheduleSave();
                  }}
                />
              ) : briefDraft.recommendation?.trim() ? (
                <div className="mt-2 min-w-0">
                  <ResearchMarkdown source={briefDraft.recommendation} />
                </div>
              ) : (
                <p className="mt-2 text-sm text-zinc-400">No recommendation yet.</p>
              )}
            </>
          ) : (
            <>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Recommendation</h3>
              <ClarificationAnswerEditor
                ref={recommendationRef}
                editorKey={`${rootKey}.recommendation`}
                value={briefDraft.recommendation ?? ""}
                onChange={(v) => {
                  setBriefDraft((b) => ({ ...b, recommendation: v }));
                  scheduleSave();
                }}
                variant="inline"
                className="mt-2"
              />
            </>
          )}
        </section>

        <section>
          {keysRich ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Key considerations</h3>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 shadow-sm hover:bg-zinc-50 print:hidden"
                  onClick={() => setEditKeyList((v) => !v)}
                >
                  {editKeyList ? "Preview" : "Edit list"}
                </button>
              </div>
              <div className="mt-2">
                {editKeyList ? (
                  <LensBoxEditor
                    ref={keyConsiderationsRef}
                    editorKey={`${rootKey}.key_considerations`}
                    items={briefDraft.key_considerations ?? []}
                    onSave={(items) => {
                      setBriefDraft((b) => ({ ...b, key_considerations: items }));
                      scheduleSave();
                    }}
                    editable
                    hideSaveHint
                    saveOnDocumentUpdate
                  />
                ) : (briefDraft.key_considerations ?? []).length ? (
                  <ul className="list-disc space-y-3 pl-5 marker:text-zinc-400">
                    {(briefDraft.key_considerations ?? []).map((k, i) => (
                      <li key={i} className="min-w-0">
                        <ResearchMarkdown source={k} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-zinc-400">No items yet.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Key considerations</h3>
              <div className="mt-2">
                <LensBoxEditor
                  ref={keyConsiderationsRef}
                  editorKey={`${rootKey}.key_considerations`}
                  items={briefDraft.key_considerations ?? []}
                  onSave={(items) => {
                    setBriefDraft((b) => ({ ...b, key_considerations: items }));
                    scheduleSave();
                  }}
                  editable
                  hideSaveHint
                  saveOnDocumentUpdate
                />
              </div>
            </>
          )}
        </section>

        <section>
          {nextRich ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Next steps</h3>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 shadow-sm hover:bg-zinc-50 print:hidden"
                  onClick={() => setEditNextList((v) => !v)}
                >
                  {editNextList ? "Preview" : "Edit list"}
                </button>
              </div>
              <div className="mt-2">
                {editNextList ? (
                  <LensBoxEditor
                    ref={nextStepsRef}
                    editorKey={`${rootKey}.next_steps`}
                    items={briefDraft.next_steps ?? []}
                    onSave={(items) => {
                      setBriefDraft((b) => ({ ...b, next_steps: items }));
                      scheduleSave();
                    }}
                    editable
                    hideSaveHint
                    saveOnDocumentUpdate
                  />
                ) : (briefDraft.next_steps ?? []).length ? (
                  <ol className="list-decimal space-y-3 pl-5 marker:font-medium marker:text-zinc-500">
                    {(briefDraft.next_steps ?? []).map((k, i) => (
                      <li key={i} className="min-w-0 pl-1">
                        <ResearchMarkdown source={k} />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-zinc-400">No steps yet.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Next steps</h3>
              <div className="mt-2">
                <LensBoxEditor
                  ref={nextStepsRef}
                  editorKey={`${rootKey}.next_steps`}
                  items={briefDraft.next_steps ?? []}
                  onSave={(items) => {
                    setBriefDraft((b) => ({ ...b, next_steps: items }));
                    scheduleSave();
                  }}
                  editable
                  hideSaveHint
                  saveOnDocumentUpdate
                />
              </div>
            </>
          )}
        </section>

        {(briefDraft.custom_sections?.length ?? 0) > 0 ? (
          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Extra sections</h3>
            {briefDraft.custom_sections!.map((section, i) => (
              <div key={`${rootKey}.custom.${i}`} className="rounded-lg border border-zinc-100 bg-zinc-50/50 p-4">
                <ClarificationAnswerEditor
                  editorKey={`${rootKey}.custom_h_${i}`}
                  value={section.heading}
                  onChange={(v) => {
                    setBriefDraft((b) => {
                      const next = [...(b.custom_sections ?? [])];
                      next[i] = { ...next[i], heading: v };
                      return { ...b, custom_sections: next };
                    });
                    scheduleSave();
                  }}
                  variant="inline"
                  className="text-sm font-semibold text-zinc-900"
                />
                <div className="mt-2 space-y-2">
                  {needsRichMarkdown(section.content) ? (
                    <>
                      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
                        <button
                          type="button"
                          className="shrink-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 shadow-sm hover:bg-zinc-50"
                          onClick={() => setEditCustomBodyIdx((cur) => (cur === i ? null : i))}
                        >
                          {editCustomBodyIdx === i ? "Preview" : "Edit markdown"}
                        </button>
                      </div>
                      {editCustomBodyIdx === i ? (
                        <textarea
                          aria-label={`${section.heading || "Section"} body markdown`}
                          className="min-h-[10rem] w-full resize-y rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm text-zinc-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          value={section.content ?? ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            setBriefDraft((b) => {
                              const next = [...(b.custom_sections ?? [])];
                              next[i] = { ...next[i], content: v };
                              return { ...b, custom_sections: next };
                            });
                            scheduleSave();
                          }}
                        />
                      ) : section.content?.trim() ? (
                        <div className="min-w-0 text-sm text-zinc-800">
                          <ResearchMarkdown source={section.content} />
                        </div>
                      ) : (
                        <p className="text-sm text-zinc-400">No content.</p>
                      )}
                    </>
                  ) : (
                    <ClarificationAnswerEditor
                      editorKey={`${rootKey}.custom_c_${i}`}
                      value={section.content ?? ""}
                      onChange={(v) => {
                        setBriefDraft((b) => {
                          const next = [...(b.custom_sections ?? [])];
                          next[i] = { ...next[i], content: v };
                          return { ...b, custom_sections: next };
                        });
                        scheduleSave();
                      }}
                      variant="inline"
                      className="text-sm text-zinc-800"
                    />
                  )}
                </div>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    );
  }
);
