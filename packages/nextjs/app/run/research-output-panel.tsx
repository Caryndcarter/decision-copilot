"use client";

import { useEffect } from "react";
import { deriveSummaryFromText, isMeaningfulResearchText } from "@/lib/research-structured-response";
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
          const displaySummary = c.summary ?? (c.main_answer ? deriveSummaryFromText(c.main_answer) : undefined);
          const title = displaySummary ?? (c.group_title ? `${c.group_title} · ${c.label}` : c.label);
          const dateStr = new Date(c.completed_at).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          });
          const subtitle = displaySummary
            ? <><span className="text-slate-400 mr-1">{c.group_title ? `${c.group_title} · ` : ""}{c.label}</span>· {dateStr}</>
            : dateStr;
          const sectionsWithBody = (c.sections ?? []).filter((s) => isMeaningfulResearchText(s.body));
          const hasMain = Boolean(c.main_answer && isMeaningfulResearchText(c.main_answer));
          const hasExtras = sectionsWithBody.length > 0;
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
              {hasMain ? (
                <div className={hasExtras ? "pb-4" : undefined}>
                  <ResearchMarkdown source={c.main_answer!} />
                </div>
              ) : null}
              {!hasMain && !hasExtras ? (
                <p className="text-sm text-slate-600">
                  Nothing was stored for this task. Check the chat summary for that send, or try the request again.
                </p>
              ) : null}
              {hasExtras ? (
                hasMain ? (
                  <div className="space-y-5 border-t border-slate-100 pt-4">
                    {sectionsWithBody.map((s, j) => (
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
                  sectionsWithBody.map((s, j) => (
                    <section key={`${c.research_id}-${j}`}>
                      <h4 className="text-sm font-semibold text-slate-900">
                        <ResearchMarkdownInline source={s.heading} />
                      </h4>
                      <div className="mt-1.5">
                        <ResearchMarkdown source={s.body} />
                      </div>
                    </section>
                  ))
                )
              ) : null}
            </CollapsibleBlock>
          );
        })
      )}
    </div>
  );
}
