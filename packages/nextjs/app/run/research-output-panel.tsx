"use client";

import { useEffect, useMemo, useState } from "react";
import type { ResearchCompletion } from "@/types/decision";

type NavItem = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  /** Shown as a small badge in the viewer */
  badge: "completed" | "preview";
};

function completionToNavItem(c: ResearchCompletion): NavItem {
  return {
    id: c.research_id,
    title: c.group_title ? `${c.group_title} · ${c.label}` : c.label,
    subtitle: new Date(c.completed_at).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
    body:
      "The assistant’s reply is in the chat thread below for now. This area is reserved for a dedicated research view: extracted claims, source links, and structured notes once that pipeline is connected.",
    badge: "completed",
  };
}

/** Placeholder “slots” for future research UX — same navigation as real completions */
export const RESEARCH_OUTPUT_PREVIEW_ENTRIES: { id: string; menuLabel: string }[] = [
  { id: "preview-sources", menuLabel: "Sources & citations (preview)" },
  { id: "preview-synthesis", menuLabel: "Research synthesis (preview)" },
  { id: "preview-compare", menuLabel: "Comparison matrix (preview)" },
];

const PREVIEW_NAV_ITEMS: NavItem[] = [
  {
    id: "preview-sources",
    title: "Sources & citations",
    subtitle: "Layout preview",
    body:
      "A list of URLs, titles, and short quotes with “open source” actions will appear here. Use the dropdown or arrows to see other preview layouts.",
    badge: "preview",
  },
  {
    id: "preview-synthesis",
    title: "Research synthesis",
    subtitle: "Layout preview",
    body:
      "A concise synthesis across sources (bullets, risks, and open questions) will live here, separate from the raw chat transcript.",
    badge: "preview",
  },
  {
    id: "preview-compare",
    title: "Comparison matrix",
    subtitle: "Layout preview",
    body:
      "Side‑by‑side comparison of vendors, options, or scenarios from web research will be shown in this slot.",
    badge: "preview",
  },
];

export interface ResearchOutputPanelProps {
  completions: ResearchCompletion[];
  /** When the header “Research” menu selects an item, parent sets this id (completion or preview-*) */
  focusNavId?: string | null;
  onFocusNavHandled?: () => void;
  className?: string;
}

export function ResearchOutputPanel({
  completions,
  focusNavId,
  onFocusNavHandled,
  className = "",
}: ResearchOutputPanelProps) {
  const items = useMemo(() => {
    const done = completions.map(completionToNavItem);
    return [...done, ...PREVIEW_NAV_ITEMS];
  }, [completions]);

  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (items.length === 0) return;
    setSelectedIndex((i) => Math.min(Math.max(0, i), items.length - 1));
  }, [items.length]);

  useEffect(() => {
    if (!focusNavId) return;
    const idx = items.findIndex((it) => it.id === focusNavId);
    if (idx >= 0) {
      setSelectedIndex(idx);
      onFocusNavHandled?.();
    }
  }, [focusNavId, items, onFocusNavHandled]);

  const current = items[selectedIndex];
  const canNavigate = items.length > 1;

  function goPrev() {
    setSelectedIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
  }

  function goNext() {
    setSelectedIndex((i) => (i >= items.length - 1 ? 0 : i + 1));
  }

  return (
    <div id="research-output-panel" className={`rounded-lg border border-dashed border-violet-300 bg-violet-50/40 ${className}`}>
      <div className="border-b border-violet-200/80 bg-violet-100/50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-violet-200 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-violet-800">
            Preview
          </span>
          <h3 className="text-sm font-semibold text-violet-900">Research output</h3>
        </div>
        <p className="mt-1 text-xs text-violet-800/90">
          Placeholder layout for future structured research results. Completed demo starters appear first; other entries preview upcoming views.
        </p>
      </div>

      <div className="space-y-3 p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <label className="sr-only" htmlFor="research-output-select">
            Select research result
          </label>
          <select
            id="research-output-select"
            value={current?.id ?? ""}
            onChange={(e) => {
              const idx = items.findIndex((it) => it.id === e.target.value);
              if (idx >= 0) setSelectedIndex(idx);
            }}
            className="w-full min-w-0 flex-1 rounded-md border border-violet-300 bg-white px-2 py-1.5 text-sm text-violet-950 shadow-sm focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 sm:max-w-[280px]"
          >
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.badge === "preview" ? `◆ ${it.title}` : it.title}
              </option>
            ))}
          </select>
          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={goPrev}
              disabled={!canNavigate}
              className="rounded-md border border-violet-300 bg-white px-2.5 py-1.5 text-xs font-medium text-violet-800 shadow-sm hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={goNext}
              disabled={!canNavigate}
              className="rounded-md border border-violet-300 bg-white px-2.5 py-1.5 text-xs font-medium text-violet-800 shadow-sm hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>

        {current && (
          <div className="rounded-md border border-violet-200 bg-white/90 p-3 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
              <p className="text-sm font-semibold text-slate-900">{current.title}</p>
              <span
                className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                  current.badge === "completed"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {current.badge === "completed" ? "Recorded" : "Future"}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-500">{current.subtitle}</p>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">{current.body}</p>
          </div>
        )}
      </div>
    </div>
  );
}
