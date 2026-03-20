"use client";

import { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from "react";
import type {
  DecisionRunResult,
  LensOutput,
  BlindSpot,
  Tradeoff,
  StakeholderImpact,
  DecisionBrief,
} from "@/types/decision";
import { LensBoxEditor, type LensBoxEditorHandle } from "./lens-box-editor";
import {
  ClarificationAnswerEditor,
  type ClarificationAnswerEditorHandle,
} from "./clarification-answer-editor";

function formatBriefDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function Section({
  title,
  children,
  className = "",
  updated,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  /** When true, show an "Updated" badge (analysis changed after clarification) */
  updated?: boolean;
}) {
  return (
    <section className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
        {updated && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">
            Updated
          </span>
        )}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

const POSTURE_LABELS: Record<string, string> = {
  explore: "Explore",
  pressure_test: "Pressure test",
  surface_risks: "Surface risks",
  generate_alternatives: "Generate alternatives",
};

function postureLabel(posture: string): string {
  return POSTURE_LABELS[posture] ?? posture.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function EditableList({
  items,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <input
            type="text"
            value={item}
            onChange={(e) => {
              const next = [...items];
              next[i] = e.target.value;
              onChange(next);
            }}
            className="flex-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
            placeholder="Item"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-slate-400 hover:text-red-600"
            aria-label="Remove"
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, ""])}
        className="text-sm text-sky-600 hover:text-sky-700"
      >
        + Add item
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="rounded bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
          Cancel
        </button>
      </div>
    </div>
  );
}

const SENTIMENT_OPTIONS: StakeholderImpact["sentiment"][] = ["positive", "negative", "neutral"];

function EditableBlindSpots({
  items,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
}: {
  items: BlindSpot[];
  onChange: (items: BlindSpot[]) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2 rounded border border-slate-200 bg-white p-2">
          <input
            type="text"
            value={item.area}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], area: e.target.value };
              onChange(next);
            }}
            placeholder="Area"
            className="flex-1 rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <input
            type="text"
            value={item.description}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], description: e.target.value };
              onChange(next);
            }}
            placeholder="Description"
            className="flex-1 rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label="Remove">
            ×
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { area: "", description: "" }])} className="text-sm text-sky-600 hover:text-sky-700">
        + Add blind spot
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={onSave} disabled={saving} className="rounded bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-700 disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
      </div>
    </div>
  );
}

function EditableTradeoffs({
  items,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
}: {
  items: Tradeoff[];
  onChange: (items: Tradeoff[]) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="space-y-2 rounded border border-slate-200 bg-white p-2">
          <input
            type="text"
            value={item.option}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], option: e.target.value };
              onChange(next);
            }}
            placeholder="Option"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <input
            type="text"
            value={item.upside}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], upside: e.target.value };
              onChange(next);
            }}
            placeholder="Upside"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <input
            type="text"
            value={item.downside}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], downside: e.target.value };
              onChange(next);
            }}
            placeholder="Downside"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label="Remove">
            × Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { option: "", upside: "", downside: "" }])} className="text-sm text-sky-600 hover:text-sky-700">
        + Add tradeoff
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={onSave} disabled={saving} className="rounded bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-700 disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
      </div>
    </div>
  );
}

function EditableStakeholderImpacts({
  items,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
}: {
  items: StakeholderImpact[];
  onChange: (items: StakeholderImpact[]) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="space-y-2 rounded border border-slate-200 bg-white p-2">
          <input
            type="text"
            value={item.stakeholder}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], stakeholder: e.target.value };
              onChange(next);
            }}
            placeholder="Stakeholder"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <select
            value={item.sentiment}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], sentiment: e.target.value as StakeholderImpact["sentiment"] };
              onChange(next);
            }}
            className="rounded border border-slate-300 px-2 py-1.5 text-sm"
          >
            {SENTIMENT_OPTIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <input
            type="text"
            value={item.impact}
            onChange={(e) => {
              const next = [...items];
              next[i] = { ...next[i], impact: e.target.value };
              onChange(next);
            }}
            placeholder="Impact"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
          <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label="Remove">
            × Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { stakeholder: "", impact: "", sentiment: "neutral" }])} className="text-sm text-sky-600 hover:text-sky-700">
        + Add stakeholder impact
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button type="button" onClick={onSave} disabled={saving} className="rounded bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-700 disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
      </div>
    </div>
  );
}

/** Section key for edit state, e.g. "risk.top_risks" */
function sectionKey(lens: string, field: string) {
  return `${lens}.${field}`;
}

/** Compare first-draft vs current to see which sections changed after clarification */
function getAnalysisChanges(result: DecisionRunResult): {
  risk: boolean;
  reversibility: boolean;
  people: boolean;
  brief: boolean;
  hasAny: boolean;
} {
  const first = result.lens_outputs_first_draft;
  const current = result.lens_outputs;
  const briefFirst = result.decision_brief_first_draft;
  const briefCurrent = result.decision_brief;
  const noFirstDraft = !first?.length;
  const noClarifications = !result.clarifications?.length;
  if (noFirstDraft || noClarifications) {
    return { risk: false, reversibility: false, people: false, brief: false, hasAny: false };
  }
  const riskFirst = first.find((o) => o.lens === "risk");
  const riskCurrent = current?.find((o) => o.lens === "risk");
  const revFirst = first.find((o) => o.lens === "reversibility");
  const revCurrent = current?.find((o) => o.lens === "reversibility");
  const peopleFirst = first.find((o) => o.lens === "people");
  const peopleCurrent = current?.find((o) => o.lens === "people");
  const risk =
    !!riskFirst &&
    !!riskCurrent &&
    JSON.stringify(riskFirst) !== JSON.stringify(riskCurrent);
  const reversibility =
    !!revFirst &&
    !!revCurrent &&
    JSON.stringify(revFirst) !== JSON.stringify(revCurrent);
  const people =
    !!peopleFirst &&
    !!peopleCurrent &&
    JSON.stringify(peopleFirst) !== JSON.stringify(peopleCurrent);
  const brief =
    !!briefFirst &&
    !!briefCurrent &&
    (briefFirst.summary !== briefCurrent.summary ||
      briefFirst.recommendation !== briefCurrent.recommendation ||
      JSON.stringify(briefFirst.key_considerations ?? []) !== JSON.stringify(briefCurrent.key_considerations ?? []) ||
      JSON.stringify(briefFirst.next_steps ?? []) !== JSON.stringify(briefCurrent.next_steps ?? []));
  const hasAny = risk || reversibility || people || brief;
  return { risk, reversibility, people, brief, hasAny };
}

/** Build new lens_outputs with one list field updated (string[] or object[]) */
function withUpdatedList(
  lensOutputs: LensOutput[],
  lensName: "risk" | "reversibility" | "people",
  field: string,
  value: string[]
): LensOutput[] {
  return lensOutputs.map((out) => {
    if (out.lens !== lensName) return out;
    return { ...out, [field]: value } as LensOutput;
  });
}

function withUpdatedField(
  lensOutputs: LensOutput[],
  lensName: "risk" | "reversibility" | "people",
  field: string,
  value: BlindSpot[] | Tradeoff[] | StakeholderImpact[]
): LensOutput[] {
  return lensOutputs.map((out) => {
    if (out.lens !== lensName) return out;
    return { ...out, [field]: value } as LensOutput;
  });
}

export interface ResultContentProps {
  result: DecisionRunResult;
  className?: string;
  /** When provided, lens sections show Edit and can be updated (saved to DB) */
  onRunUpdate?: (updated: DecisionRunResult) => void;
  /** When editing a variant, pass its ID so edits are saved to the variant */
  variantId?: string;
  /** Called when brief draft changes (so parent can pass to chat for LLM context) */
  onBriefChange?: (brief: DecisionBrief) => void;
}

export interface ResultContentHandle {
  /** Return the current brief with latest edits from all editors (for chat context at send time) */
  getCurrentBrief(): DecisionBrief | null;
}

export const ResultContent = forwardRef<ResultContentHandle, ResultContentProps>(function ResultContent(
  { result, className = "", onRunUpdate, variantId, onBriefChange },
  ref
) {
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [draftBlindSpots, setDraftBlindSpots] = useState<BlindSpot[]>([]);
  const [draftTradeoffs, setDraftTradeoffs] = useState<Tradeoff[]>([]);
  const [draftStakeholderImpacts, setDraftStakeholderImpacts] = useState<StakeholderImpact[]>([]);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [briefSaving, setBriefSaving] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [briefDraft, setBriefDraft] = useState<DecisionBrief | null>(null);
  const briefDraftRef = useRef<DecisionBrief | null>(null);
  briefDraftRef.current = briefDraft;
  const keyConsiderationsRef = useRef<LensBoxEditorHandle>(null);
  const nextStepsRef = useRef<LensBoxEditorHandle>(null);
  const titleRef = useRef<ClarificationAnswerEditorHandle>(null);
  const summaryRef = useRef<ClarificationAnswerEditorHandle>(null);
  const recommendationBodyRef = useRef<ClarificationAnswerEditorHandle>(null);

  const analysisChanges = getAnalysisChanges(result);

  const riskLens = result.lens_outputs?.find((o) => o.lens === "risk") as
    | (LensOutput & { top_risks?: string[] })
    | undefined;
  const reversibilityLens = result.lens_outputs?.find((o) => o.lens === "reversibility") as
    | (LensOutput & { irreversible_steps?: string[]; safe_to_try_first?: string[] })
    | undefined;
  const peopleLens = result.lens_outputs?.find((o) => o.lens === "people") as
    | (LensOutput & { stakeholder_impacts?: { stakeholder: string; impact: string; sentiment: string }[]; execution_risks?: string[] })
    | undefined;
  const statusLabel =
    result.status === "awaiting_clarification"
      ? "Awaiting clarification"
      : result.status === "complete"
        ? "Complete"
        : result.status === "pending_brief"
          ? "Lenses complete (brief pending)"
          : result.status;

  async function saveLensUpdate(nextLensOutputs: LensOutput[]) {
    if (!onRunUpdate) return;
    setEditError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/decision/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "update_lens_outputs", run_id: result.run_id, lens_outputs: nextLensOutputs }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || "Failed to save");
        return;
      }
      onRunUpdate(data as DecisionRunResult);
      setEditingSection(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function saveLensListUpdate(
    lensName: "risk" | "reversibility" | "people",
    field: string,
    items: string[]
  ) {
    await saveLensUpdate(withUpdatedList(result.lens_outputs, lensName, field, items));
  }

  function cancelEditing() {
    setEditingSection(null);
    setEditError(null);
  }

  function startEditingBlindSpots(current: BlindSpot[]) {
    setEditingSection(sectionKey("risk", "blind_spots"));
    setDraftBlindSpots(current.length ? current.map((b) => ({ ...b })) : [{ area: "", description: "" }]);
    setEditError(null);
  }
  function startEditingTradeoffs(current: Tradeoff[]) {
    setEditingSection(sectionKey("risk", "tradeoffs"));
    setDraftTradeoffs(current.length ? current.map((t) => ({ ...t })) : [{ option: "", upside: "", downside: "" }]);
    setEditError(null);
  }
  function startEditingStakeholderImpacts(current: StakeholderImpact[]) {
    setEditingSection(sectionKey("people", "stakeholder_impacts"));
    setDraftStakeholderImpacts(
      current.length ? current.map((s) => ({ ...s })) : [{ stakeholder: "", impact: "", sentiment: "neutral" }]
    );
    setEditError(null);
  }

  const canEdit =
    Boolean(onRunUpdate) &&
    (result.status === "complete" || result.status === "pending_brief");

  useEffect(() => {
    if (result.decision_brief) {
      setBriefDraft({
        ...result.decision_brief,
        custom_sections: result.decision_brief.custom_sections ?? [],
      });
    }
  }, [result.decision_brief]);

  // Notify parent of brief changes so chat can use latest content
  useEffect(() => {
    if (briefDraft && onBriefChange) {
      onBriefChange(briefDraft);
    }
  }, [briefDraft, onBriefChange]);

  async function saveBrief(updates: Partial<DecisionBrief>) {
    if (!onRunUpdate || !result.decision_brief) return;
    setBriefError(null);
    setBriefSaving(true);
    try {
      const res = await fetch("/api/decision/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "update_brief",
          run_id: result.run_id,
          decision_brief: { ...result.decision_brief, ...updates },
          ...(variantId && { variant_id: variantId }),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBriefError(data.error || "Failed to save brief");
        return;
      }
      onRunUpdate(data as DecisionRunResult);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : "Failed to save brief");
    } finally {
      setBriefSaving(false);
    }
  }

  const isStubBrief =
    result.decision_brief &&
    result.decision_brief.summary === "Pending implementation" &&
    result.decision_brief.recommendation === "Pending implementation" &&
    !result.decision_brief.key_considerations?.length &&
    !result.decision_brief.next_steps?.length;

  function persistBrief() {
    if (!briefDraft || !result.decision_brief) return;
    const merged = getCurrentBriefMerged();
    if (!merged) return;
    saveBrief(merged);
  }

  /** Build current brief from refs + briefDraft so chat always gets latest at send time */
  function getCurrentBriefMerged(): Partial<DecisionBrief> | null {
    const draft = briefDraftRef.current;
    if (!draft || !result.decision_brief) return null;
    const title = titleRef.current?.getValue() ?? draft.title;
    const summary = summaryRef.current?.getValue() ?? briefDraft.summary;
    const recommendation =
      recommendationBodyRef.current?.getValue() ??
      ((draft.recommendation ?? "").includes("\n")
        ? (draft.recommendation ?? "").split("\n").slice(1).join("\n")
        : draft.recommendation ?? "");
    const keyConsiderations = keyConsiderationsRef.current?.getItems() ?? draft.key_considerations ?? [];
    const nextSteps = nextStepsRef.current?.getItems() ?? draft.next_steps ?? [];
    return {
      ...draft,
      title: title || "Decision brief",
      summary: summary ?? "",
      recommendation: recommendation ?? "",
      key_considerations: keyConsiderations,
      next_steps: nextSteps,
      custom_sections: draft.custom_sections ?? result.decision_brief.custom_sections ?? [],
    };
  }

  const getCurrentBrief = useCallback((): DecisionBrief | null => {
    const merged = getCurrentBriefMerged();
    const draft = briefDraftRef.current;
    if (!merged || !draft) return null;
    return {
      ...draft,
      ...merged,
      generated_at: draft.generated_at ?? result.decision_brief?.generated_at ?? new Date().toISOString(),
    };
  }, [result.decision_brief]);

  useImperativeHandle(ref, () => ({ getCurrentBrief }), [getCurrentBrief]);

  return (
    <div className={className}>
      {/* Context */}
      <Card className="mb-6">
        <Section title="Context">
          <p className="text-slate-800">
            <span className="font-medium">Situation:</span> {result.intake.situation}
          </p>
          <p className="mt-2 text-slate-800">
            <span className="font-medium">Constraints:</span> {result.intake.constraints}
          </p>
          <p className="mt-2 text-slate-600">
            <span className="font-medium">Posture:</span> {postureLabel(result.intake.posture)}
            {result.intake.leaning_direction && ` · Leaning toward: ${result.intake.leaning_direction}`}
          </p>
        </Section>
        <div className="mt-3">
          <span
            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
              result.status === "complete"
                ? "bg-emerald-100 text-emerald-800"
                : result.status === "awaiting_clarification"
                  ? "bg-amber-100 text-amber-800"
                  : result.status === "pending_brief"
                    ? "bg-sky-100 text-sky-800"
                    : "bg-slate-100 text-slate-700"
            }`}
          >
            {statusLabel}
          </span>
        </div>
      </Card>

      {analysisChanges.hasAny && (
        <div className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50/80 px-4 py-3">
          <p className="text-sm font-medium text-emerald-900">
            Your clarification answers refined the analysis. The following sections were updated:
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-2 text-sm text-emerald-800">
            {analysisChanges.risk && (
              <li className="rounded bg-emerald-100 px-2 py-0.5 font-medium">Risk analysis</li>
            )}
            {analysisChanges.reversibility && (
              <li className="rounded bg-emerald-100 px-2 py-0.5 font-medium">Reversibility</li>
            )}
            {analysisChanges.people && (
              <li className="rounded bg-emerald-100 px-2 py-0.5 font-medium">People</li>
            )}
            {analysisChanges.brief && (
              <li className="rounded bg-emerald-100 px-2 py-0.5 font-medium">Decision brief</li>
            )}
          </ul>
        </div>
      )}

      {/* Risk (rose tint) */}
      {riskLens && (
        <div className="mt-6 space-y-4">
          {(riskLens.top_risks?.length || canEdit) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
              <Section title="Top risks" updated={analysisChanges.risk}>
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("risk", "top_risks")}
                    items={riskLens.top_risks ?? []}
                    onSave={(items) => saveLensListUpdate("risk", "top_risks", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : riskLens.top_risks?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {riskLens.top_risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
          {(riskLens.assumptions_detected?.length || canEdit) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
              <Section title="Assumptions detected">
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("risk", "assumptions_detected")}
                    items={riskLens.assumptions_detected ?? []}
                    onSave={(items) => saveLensListUpdate("risk", "assumptions_detected", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : riskLens.assumptions_detected?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {riskLens.assumptions_detected.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
          {(riskLens.blind_spots?.length || canEdit) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
              <Section title="Blind spots">
                {editingSection === sectionKey("risk", "blind_spots") ? (
                  <EditableBlindSpots
                    items={draftBlindSpots}
                    onChange={setDraftBlindSpots}
                    onSave={() => saveLensUpdate(withUpdatedField(result.lens_outputs, "risk", "blind_spots", draftBlindSpots.filter((b) => b.area.trim() || b.description.trim())))}
                    onCancel={cancelEditing}
                    saving={saving}
                    error={editError}
                  />
                ) : (
                  <>
                    {riskLens.blind_spots?.length ? (
                      <ul className="space-y-3">
                        {riskLens.blind_spots.map((b, i) => (
                          <li key={i} className="border-l-2 border-amber-300 pl-3">
                            <span className="font-medium text-slate-800">{b.area}:</span>{" "}
                            <span className="text-slate-700">{b.description}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-500 text-sm">No items. Edit to add.</p>
                    )}
                    {canEdit && (
                      <button type="button" onClick={() => startEditingBlindSpots(riskLens.blind_spots ?? [])} className="mt-2 text-sm text-sky-600 hover:text-sky-700">
                        Edit
                      </button>
                    )}
                  </>
                )}
              </Section>
            </div>
          )}
          {(riskLens.tradeoffs?.length || canEdit) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
              <Section title="Tradeoffs">
                {editingSection === sectionKey("risk", "tradeoffs") ? (
                  <EditableTradeoffs
                    items={draftTradeoffs}
                    onChange={setDraftTradeoffs}
                    onSave={() => saveLensUpdate(withUpdatedField(result.lens_outputs, "risk", "tradeoffs", draftTradeoffs.filter((t) => t.option.trim() || t.upside.trim() || t.downside.trim())))}
                    onCancel={cancelEditing}
                    saving={saving}
                    error={editError}
                  />
                ) : (
                  <>
                    {riskLens.tradeoffs?.length ? (
                      <div className="space-y-4">
                        {riskLens.tradeoffs.map((t, i) => (
                          <div key={i} className="rounded border border-slate-200 bg-slate-50/50 p-3">
                            <p className="font-medium text-slate-800">{t.option}</p>
                            <p className="mt-1 text-sm text-emerald-700">
                              <span className="font-medium">Upside:</span> {t.upside}
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              <span className="font-medium">Downside:</span> {t.downside}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-500 text-sm">No items. Edit to add.</p>
                    )}
                    {canEdit && (
                      <button type="button" onClick={() => startEditingTradeoffs(riskLens.tradeoffs ?? [])} className="mt-2 text-sm text-sky-600 hover:text-sky-700">
                        Edit
                      </button>
                    )}
                  </>
                )}
              </Section>
            </div>
          )}
          {(riskLens.remaining_uncertainty?.length || canEdit) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
              <Section title="Remaining uncertainty">
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("risk", "remaining_uncertainty")}
                    items={riskLens.remaining_uncertainty ?? []}
                    onSave={(items) => saveLensListUpdate("risk", "remaining_uncertainty", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : riskLens.remaining_uncertainty?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {riskLens.remaining_uncertainty.map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
        </div>
      )}

      {/* Reversibility (amber) */}
      {reversibilityLens && (
        <div className="mt-6 space-y-4">
          {(reversibilityLens.irreversible_steps?.length || canEdit) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-4 shadow-sm">
              <Section title="Irreversible steps" updated={analysisChanges.reversibility}>
                <p className="mb-2 text-sm text-slate-600">
                  Steps or commitments that would be hard or impossible to undo.
                </p>
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("reversibility", "irreversible_steps")}
                    items={reversibilityLens.irreversible_steps ?? []}
                    onSave={(items) => saveLensListUpdate("reversibility", "irreversible_steps", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : reversibilityLens.irreversible_steps?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {reversibilityLens.irreversible_steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
          {(reversibilityLens.safe_to_try_first?.length || canEdit) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-4 shadow-sm">
              <Section title="Safe to try first">
                <p className="mb-2 text-sm text-slate-600">
                  Low-commitment steps or experiments you could try with minimal downside.
                </p>
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("reversibility", "safe_to_try_first")}
                    items={reversibilityLens.safe_to_try_first ?? []}
                    onSave={(items) => saveLensListUpdate("reversibility", "safe_to_try_first", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : reversibilityLens.safe_to_try_first?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {reversibilityLens.safe_to_try_first.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
        </div>
      )}

      {/* People (violet tint) */}
      {peopleLens && (
        <div className="mt-6 space-y-4">
          {(peopleLens.stakeholder_impacts?.length || canEdit) && (
            <div className="rounded-lg border border-violet-200 bg-violet-50/80 p-4 shadow-sm">
              <Section title="Stakeholder impacts" updated={analysisChanges.people}>
                <p className="mb-3 text-sm text-slate-600">Who is affected by this decision and how.</p>
                {editingSection === sectionKey("people", "stakeholder_impacts") ? (
                  <EditableStakeholderImpacts
                    items={draftStakeholderImpacts}
                    onChange={setDraftStakeholderImpacts}
                    onSave={() => saveLensUpdate(withUpdatedField(result.lens_outputs, "people", "stakeholder_impacts", draftStakeholderImpacts.filter((s) => s.stakeholder.trim() || s.impact.trim())))}
                    onCancel={cancelEditing}
                    saving={saving}
                    error={editError}
                  />
                ) : (
                  <>
                    {peopleLens.stakeholder_impacts?.length ? (
                      <ul className="space-y-3">
                        {peopleLens.stakeholder_impacts.map((s, i) => (
                          <li key={i} className="flex flex-col gap-1">
                            <span className="font-medium text-slate-800">{s.stakeholder}</span>
                            <span
                              className={`inline-flex w-fit rounded-full px-2 py-0.5 text-xs font-medium ${
                                s.sentiment === "positive"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : s.sentiment === "negative"
                                    ? "bg-red-100 text-red-800"
                                    : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {s.sentiment}
                            </span>
                            <span className="text-slate-700">{s.impact}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-500 text-sm">No items. Edit to add.</p>
                    )}
                    {canEdit && (
                      <button type="button" onClick={() => startEditingStakeholderImpacts(peopleLens.stakeholder_impacts ?? [])} className="mt-2 text-sm text-sky-600 hover:text-sky-700">
                        Edit
                      </button>
                    )}
                  </>
                )}
              </Section>
            </div>
          )}
          {(peopleLens.execution_risks?.length || canEdit) && (
            <div className="rounded-lg border border-violet-200 bg-violet-50/80 p-4 shadow-sm">
              <Section title="Execution risks">
                <p className="mb-2 text-sm text-slate-600">
                  Risks to successful execution: adoption, resistance, capability gaps, coordination.
                </p>
                {canEdit ? (
                  <LensBoxEditor
                    editorKey={sectionKey("people", "execution_risks")}
                    items={peopleLens.execution_risks ?? []}
                    onSave={(items) => saveLensListUpdate("people", "execution_risks", items)}
                    editable={true}
                    hideSaveHint
                  />
                ) : peopleLens.execution_risks?.length ? (
                  <ul className="list-inside list-disc space-y-1.5 text-slate-700">
                    {peopleLens.execution_risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500 text-sm">No items.</p>
                )}
              </Section>
            </div>
          )}
        </div>
      )}

      {/* Decision brief */}
      {result.decision_brief && (
        <div className="mt-6 rounded-lg border border-sky-200 bg-sky-50 p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0 flex-1">
              {canEdit && !isStubBrief && briefDraft ? (
                <div className="min-w-0 flex-1">
                  <ClarificationAnswerEditor
                    ref={titleRef}
                    editorKey="brief.title"
                    value={briefDraft.title || "Decision brief"}
                    onChange={(v) => {
                      setBriefDraft((b) => (b ? { ...b, title: v || "Decision brief" } : null));
                      persistBrief();
                    }}
                    variant="inline"
                    className="text-lg font-semibold text-slate-900"
                  />
                </div>
              ) : (
                <h2 className="text-lg font-semibold text-slate-900">
                  {result.decision_brief.title || "Decision brief"}
                </h2>
              )}
              {result.decision_brief.generated_at && (
                <p className="text-xs text-slate-500">
                  Generated {formatBriefDate(result.decision_brief.generated_at)}
                </p>
              )}
            </div>
            {analysisChanges.brief && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">
                Updated
              </span>
            )}
          </div>
          <div className="mt-3">
            {isStubBrief ? (
              <p className="text-slate-500 italic">
                Brief synthesis not yet implemented. Your answers were used to re-run the lenses above; a
                summarized recommendation will appear here once synthesis is added.
              </p>
            ) : canEdit && briefDraft ? (
              <>
                <div className="mt-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Summary</h2>
                  <ClarificationAnswerEditor
                    ref={summaryRef}
                    editorKey="brief.summary"
                    value={briefDraft.summary}
                    onChange={(v) => {
                      setBriefDraft((b) => (b ? { ...b, summary: v } : null));
                      persistBrief();
                    }}
                    variant="inline"
                    className="mt-2"
                  />
                </div>
                <div className="mt-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Recommendation</h2>
                  <ClarificationAnswerEditor
                    ref={recommendationBodyRef}
                    editorKey="brief.recommendation_body"
                    value={
                      (briefDraft.recommendation ?? "").includes("\n")
                        ? (briefDraft.recommendation ?? "").split("\n").slice(1).join("\n")
                        : briefDraft.recommendation ?? ""
                    }
                    onChange={(body) => {
                      setBriefDraft((b) => (b ? { ...b, recommendation: body } : null));
                      persistBrief();
                    }}
                    variant="inline"
                    className="mt-2"
                  />
                </div>
                <div className="mt-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Key considerations</h2>
                  <div className="mt-2">
                  <LensBoxEditor
                    ref={keyConsiderationsRef}
                    editorKey="brief.key_considerations"
                    items={briefDraft.key_considerations ?? []}
                    onSave={(items) => {
                      setBriefDraft((b) => (b ? { ...b, key_considerations: items } : null));
                      persistBrief();
                    }}
                    editable={true}
                    hideSaveHint
                  />
                  </div>
                </div>
                <div className="mt-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Next steps</h2>
                  <div className="mt-2">
                  <LensBoxEditor
                    ref={nextStepsRef}
                    editorKey="brief.next_steps"
                    items={briefDraft.next_steps ?? []}
                    onSave={(items) => {
                      setBriefDraft((b) => (b ? { ...b, next_steps: items } : null));
                      persistBrief();
                    }}
                    editable={true}
                    hideSaveHint
                  />
                  </div>
                </div>
                {/* Custom sections from variants - editable */}
                {briefDraft.custom_sections?.map((section, i) => (
                  <div key={i} className="mt-4 border-t border-sky-200 pt-4">
                    <ClarificationAnswerEditor
                      editorKey={`brief.custom_section_heading_${i}`}
                      value={section.heading}
                      onChange={(v) => {
                        const updatedSections = [...(briefDraft.custom_sections ?? [])];
                        updatedSections[i] = { ...updatedSections[i], heading: v };
                        setBriefDraft((b) => (b ? { ...b, custom_sections: updatedSections } : null));
                        // Pass updated sections directly to avoid state race condition
                        saveBrief({ custom_sections: updatedSections });
                      }}
                      variant="inline"
                      className="text-sm font-semibold uppercase tracking-wide text-slate-600"
                    />
                    <ClarificationAnswerEditor
                      editorKey={`brief.custom_section_content_${i}`}
                      value={section.content}
                      onChange={(v) => {
                        const updatedSections = [...(briefDraft.custom_sections ?? [])];
                        updatedSections[i] = { ...updatedSections[i], content: v };
                        setBriefDraft((b) => (b ? { ...b, custom_sections: updatedSections } : null));
                        // Pass updated sections directly to avoid state race condition
                        saveBrief({ custom_sections: updatedSections });
                      }}
                      variant="inline"
                      className="mt-2 text-slate-700"
                    />
                  </div>
                ))}
                {briefError && <p className="mt-2 text-sm text-red-600">{briefError}</p>}
              </>
            ) : (
              <>
                <p className="text-slate-800">{result.decision_brief.summary}</p>
                <p className="mt-3 text-slate-800">
                  {result.decision_brief.recommendation?.includes("\n")
                    ? result.decision_brief.recommendation.split("\n").slice(1).join("\n") ||
                      result.decision_brief.recommendation
                    : result.decision_brief.recommendation}
                </p>
                {result.decision_brief.key_considerations?.length > 0 && (
                  <ul className="mt-2 list-inside list-disc text-slate-700">
                    {result.decision_brief.key_considerations.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                )}
                {result.decision_brief.next_steps?.length > 0 && (
                  <ul className="mt-2 list-inside list-disc text-slate-700">
                    {result.decision_brief.next_steps.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                )}
                {(result.decision_brief.custom_sections ?? briefDraft?.custom_sections)?.map((section, i) => (
                  <div key={i} className="mt-4 border-t border-sky-200 pt-4">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600">{section.heading}</h3>
                    <div className="mt-2 text-slate-700 whitespace-pre-wrap">{section.content}</div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
