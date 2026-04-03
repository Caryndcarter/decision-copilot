import type { DecisionBrief, DecisionRunResult, DemoScenarioId } from "@/types/decision";

const POSTURE_LABELS: Record<string, string> = {
  explore: "Explore",
  pressure_test: "Pressure test",
  surface_risks: "Surface risks",
  generate_alternatives: "Generate alternatives",
};

const DEMO_SCENARIO_HEADLINES: Record<DemoScenarioId, string> = {
  "slack-to-teams": "Slack → Teams migration (demo)",
  "vp-sales-underperforming": "Underperforming VP Sales (demo)",
  "vercel-to-aws": "Vercel to AWS (demo)",
};

/** Readable posture (matches existing UI copy). */
export function runPostureLabel(posture: string): string {
  return POSTURE_LABELS[posture] ?? posture.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Readable provider name for run chrome. */
export function runProviderLabel(provider: string | undefined): string {
  if (provider === "anthropic") return "Anthropic";
  if (provider === "gemini") return "Google Gemini";
  return "OpenAI";
}

function truncateWords(s: string, maxLen: number): string {
  const t = s.trim().replace(/\s+/g, " ");
  if (t.length <= maxLen) return t;
  const cut = t.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > maxLen * 0.5 ? cut.slice(0, lastSpace) : cut;
  return `${base}…`;
}

function firstSituationLine(situation: string): string {
  const line = situation.split(/\r?\n/).find((l) => l.trim().length > 0) ?? situation;
  return line.trim();
}

function isStubBrief(b: DecisionBrief): boolean {
  return (
    b.summary === "Pending implementation" &&
    b.recommendation === "Pending implementation" &&
    !(b.key_considerations?.length || b.next_steps?.length)
  );
}

/**
 * Best short headline for the decision itself (before posture / provider).
 * Prefers demo label, then a non-default brief title, then first line of summary (if brief is real),
 * then situation text.
 */
export function runHeadline(run: DecisionRunResult, options?: { maxLen?: number }): string {
  const maxLen = options?.maxLen ?? 70;

  if (run.demo_scenario_id && run.demo_scenario_id in DEMO_SCENARIO_HEADLINES) {
    return DEMO_SCENARIO_HEADLINES[run.demo_scenario_id as DemoScenarioId];
  }

  const brief = run.decision_brief;
  const title = brief?.title?.trim();
  if (title && title !== "Decision brief") {
    return truncateWords(title, maxLen);
  }

  const storedTitle = run.decision_title?.trim();
  if (storedTitle) {
    return truncateWords(storedTitle, maxLen);
  }

  if (brief && title === "Decision brief" && !isStubBrief(brief)) {
    const summaryLine =
      brief.summary?.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? brief.summary?.trim();
    if (summaryLine && summaryLine !== "Pending implementation") {
      return truncateWords(summaryLine, maxLen);
    }
  }

  return truncateWords(firstSituationLine(run.intake.situation), maxLen);
}

export interface RunDisplayNameOptions {
  /** Max characters for the decision headline segment (truncated on a word boundary). */
  maxHeadlineLen?: number;
}

/**
 * Human-facing run name: **what the decision is about** · posture · provider.
 * Replaces plain "Generate alternatives — OpenAI" style labels in nav and headers.
 */
export function runDisplayName(run: DecisionRunResult, options?: RunDisplayNameOptions): string {
  const headline = runHeadline(run, { maxLen: options?.maxHeadlineLen ?? 70 });
  const posture = runPostureLabel(run.intake.posture);
  const provider = runProviderLabel(run.llm_provider);
  return `${headline} · ${posture} · ${provider}`;
}

/** Short label for global page headers: `Posture — Provider` (original chrome). */
export function runShortChromeLabel(run: DecisionRunResult): string {
  return `${runPostureLabel(run.intake.posture)} — ${runProviderLabel(run.llm_provider)}`;
}
