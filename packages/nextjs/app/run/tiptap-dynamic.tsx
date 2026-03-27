"use client";

import dynamic from "next/dynamic";

function LensLoading() {
  return (
    <div className="animate-pulse rounded border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm text-slate-500">Loading editor…</p>
    </div>
  );
}

function AnswerLoading() {
  return (
    <div className="animate-pulse rounded border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-sm text-slate-500">Loading editor…</p>
    </div>
  );
}

/** TipTap must not SSR: avoids hydration races; pairs with `immediatelyRender: true` inside. */
export const LensBoxEditor = dynamic(() => import("./lens-box-editor").then((m) => m.LensBoxEditor), {
  ssr: false,
  loading: LensLoading,
});

export const ClarificationAnswerEditor = dynamic(
  () => import("./clarification-answer-editor").then((m) => m.ClarificationAnswerEditor),
  { ssr: false, loading: AnswerLoading },
);

export type { LensBoxEditorHandle } from "./lens-box-editor";
export type { ClarificationAnswerEditorHandle } from "./clarification-answer-editor";
