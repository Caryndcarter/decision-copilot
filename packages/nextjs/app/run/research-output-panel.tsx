"use client";

import { useEffect } from "react";
import type { ResearchCompletion } from "@/types/decision";
import { CollapsibleBlock } from "./collapsible-block";
import { ResearchMarkdown, ResearchMarkdownInline } from "./research-markdown";

export interface ResearchOutputPanelProps {
  completions: ResearchCompletion[];
  /** When the header “Research” menu selects a completion, scroll it into view */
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
  useEffect(() => {
    if (!focusNavId) return;
    const el = document.getElementById(`research-completion-${focusNavId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      onFocusNavHandled?.();
    }
  }, [focusNavId, onFocusNavHandled]);

  return (
    <div className={`space-y-3 ${className}`}>
      {completions.length === 0 ? (
        <p className="rounded-md border border-violet-200/80 bg-white/80 px-3 py-4 text-sm text-slate-600">
          No research tasks yet. Use a research starter in the chat on the right (or your own prompt with the same flow).
          The full write-up for each task appears here; chat shows only a short summary with a link.
        </p>
      ) : (
        completions.map((c, i) => {
          const title = c.group_title ? `${c.group_title} · ${c.label}` : c.label;
          const subtitle = new Date(c.completed_at).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          });
          const sections = c.sections ?? [];
          const isLatest = i === completions.length - 1;

          return (
            <CollapsibleBlock
              key={c.research_id}
              id={`research-completion-${c.research_id}`}
              title={title}
              subtitle={subtitle}
              defaultOpen={isLatest}
              className="border-violet-200 bg-white shadow-sm"
              bodyClassName="space-y-5 px-3 pb-4 pt-2"
            >
              {c.main_answer ? (
                <div className="border-b border-slate-100 pb-4">
                  <ResearchMarkdown source={c.main_answer} />
                </div>
              ) : null}
              {sections.length === 0 ? (
                c.main_answer ? (
                  <p className="text-xs text-slate-500">
                    No add-ons for this task — the answer above is complete.
                  </p>
                ) : (
                  <p className="text-sm text-slate-600">
                    Nothing was stored for this task. Check the chat summary for that send, or try the request again.
                  </p>
                )
              ) : c.main_answer ? (
                <div className="space-y-5 border-t border-slate-100 pt-4">
                  {sections.map((s, j) => (
                    <section key={`${c.research_id}-${j}`}>
                      <h4 className="text-sm font-semibold text-slate-900">
                        <ResearchMarkdownInline source={s.heading} />
                      </h4>
                      <div className="mt-1.5">
                        <ResearchMarkdown source={s.body} />
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                sections.map((s, j) => (
                  <section key={`${c.research_id}-${j}`}>
                    <h4 className="text-sm font-semibold text-slate-900">
                      <ResearchMarkdownInline source={s.heading} />
                    </h4>
                    <div className="mt-1.5">
                      <ResearchMarkdown source={s.body} />
                    </div>
                  </section>
                ))
              )}
            </CollapsibleBlock>
          );
        })
      )}
    </div>
  );
}
