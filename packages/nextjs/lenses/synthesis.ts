/**
 * Cross-Provider Synthesis Lens
 *
 * Compares analyses from multiple LLM providers for the same decision + posture,
 * identifying consensus, majority views, and minority opinions.
 *
 * Works with any combination of complete and pre-clarification (draft) runs.
 * Draft runs use lens_outputs_first_draft; complete runs use final lens_outputs.
 *
 * Always uses Anthropic (claude-sonnet-4-6) — large context window, best reasoning.
 *
 * SERVER-ONLY: Do not import from client/UI code.
 */

import "server-only";
import { anthropic } from "@/llm/anthropic";
import type { LLMMessage } from "@/llm/types";
import type {
  DecisionRunResult,
  LensOutput,
  DecisionBrief,
  ProviderSynthesis,
  ResearchCompletion,
  SynthesisPoint,
  LLMProviderName,
} from "@/types/decision";
import { normalizeSynthesisProviderLabel, runProviderLabel } from "@/lib/run-display-name";

/** Internal representation of a run prepared for synthesis */
interface RunEntry {
  run: DecisionRunResult;
  isDraft: boolean;
  lensOutputs: LensOutput[];
  brief: DecisionBrief | undefined;
}

const SYNTHESIS_SCHEMA = {
  type: "object",
  properties: {
    overall_summary: {
      type: "string",
      description:
        "2–4 sentence narrative summarising what the AI models collectively found, noting the general level of agreement. If some analyses are pre-clarification drafts, mention that where relevant.",
    },
    consensus: {
      type: "array",
      description: "Points that ALL providers agree on (providers list must include every provider). Include 2–6 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string", description: "Short label for this consensus point (e.g. 'Timeline risk')" },
          description: { type: "string", description: "What the models agree on and why it matters" },
          providers: {
            type: "array",
            items: { type: "string" },
            description:
              "Provider display names that raised this point — use EXACTLY the same spelling as the ## headers in the prompt (e.g. OpenAI, Anthropic, Google Gemini). For minority_opinions use exactly one provider per item.",
          },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
    majority_view: {
      type: "array",
      description: "Points raised by more than half but NOT all providers — do not include here if all providers agree (use consensus instead). Include 0–4 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          description: { type: "string" },
          providers: {
            type: "array",
            items: { type: "string" },
            description: "Exact provider labels as in section headers (OpenAI, Anthropic, Google Gemini).",
          },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
    minority_opinions: {
      type: "array",
      description:
        "Points raised by only one provider that the others missed or downplayed. These are often the most valuable. Include 0–4 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          description: { type: "string" },
          providers: {
            type: "array",
            items: { type: "string" },
            description:
              "Exactly one string: which single model raised this minority view — same label as its ## header (OpenAI, Anthropic, or Google Gemini).",
          },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
  },
  required: ["overall_summary", "consensus", "majority_view", "minority_opinions"],
  additionalProperties: false,
} as const;

function formatRunForPrompt(entry: RunEntry): string {
  const label = runProviderLabel(entry.run.llm_provider);
  const draftNote = entry.isDraft ? " *(pre-clarification draft — clarification questions not yet answered)*" : "";
  const lines: string[] = [`## ${label}${draftNote}`];

  if (entry.brief) {
    lines.push(`**Recommendation:** ${entry.brief.recommendation}`);
    if (entry.brief.key_considerations?.length) {
      lines.push(`**Key considerations:**\n${entry.brief.key_considerations.map((c) => `- ${c}`).join("\n")}`);
    }
  }

  for (const out of entry.lensOutputs) {
    if (out.lens === "risk") {
      if (out.top_risks?.length)
        lines.push(`**Top risks:**\n${out.top_risks.map((r) => `- ${r}`).join("\n")}`);
      if (out.blind_spots?.length)
        lines.push(`**Blind spots:**\n${out.blind_spots.map((b) => `- ${b.area}: ${b.description}`).join("\n")}`);
    } else if (out.lens === "reversibility") {
      if (out.irreversible_steps?.length)
        lines.push(`**Irreversible steps:**\n${out.irreversible_steps.map((s) => `- ${s}`).join("\n")}`);
      if (out.safe_to_try_first?.length)
        lines.push(`**Safe to try first:**\n${out.safe_to_try_first.map((s) => `- ${s}`).join("\n")}`);
    } else if (out.lens === "people") {
      if (out.stakeholder_impacts?.length)
        lines.push(`**Stakeholder impacts:**\n${out.stakeholder_impacts.map((s) => `- ${s.stakeholder} (${s.sentiment}): ${s.impact}`).join("\n")}`);
      if (out.execution_risks?.length)
        lines.push(`**Execution risks:**\n${out.execution_risks.map((r) => `- ${r}`).join("\n")}`);
    }
    if (out.tradeoffs?.length)
      lines.push(`**Tradeoffs:**\n${out.tradeoffs.map((t) => `- ${t.option}: ↑ ${t.upside} / ↓ ${t.downside}`).join("\n")}`);
    if (out.remaining_uncertainty?.length)
      lines.push(`**Remaining uncertainty:**\n${out.remaining_uncertainty.map((u) => `- ${u}`).join("\n")}`);
  }

  return lines.join("\n\n");
}

function buildSynthesisPrompt(entries: RunEntry[]): LLMMessage[] {
  const first = entries[0].run;
  const providerNames = entries.map((e) => runProviderLabel(e.run.llm_provider)).join(", ");
  const hasDrafts = entries.some((e) => e.isDraft);

  const draftWarning = hasDrafts
    ? `\nNote: some analyses below are pre-clarification drafts (marked). They represent the model's first-pass analysis before follow-up questions were answered. Weight final analyses more heavily, but drafts still carry useful signal — especially for consensus points that appear in both draft and final form.\n`
    : "";

  const systemPrompt = `You are a meta-analyst comparing decision analyses produced by different AI models (${providerNames}).
${draftWarning}
Your job is to identify:
- **Consensus**: what all (or nearly all) models agree on — high-confidence signals
- **Majority view**: what most but not all models say — worth noting
- **Minority opinions**: what only one model raised — potentially the most valuable, as it may catch something the others missed

If research findings are provided, incorporate them into your synthesis — reference them when they support, challenge, or add nuance to what the models found. Do not ignore research findings.

Be specific. Reference the actual content of each analysis. Do not pad with generalities.`;

  // Collect deduplicated research completions from all runs
  const researchById = new Map<string, ResearchCompletion>();
  for (const entry of entries) {
    for (const rc of entry.run.research_completions ?? []) {
      if (!researchById.has(rc.research_id)) {
        researchById.set(rc.research_id, rc);
      }
    }
  }
  const researchCompletions = [...researchById.values()];

  const researchSection =
    researchCompletions.length > 0
      ? `\n\n---\n\n## Research findings (user-initiated)\nThe following research was run as part of this decision. Use these findings to enrich your synthesis.\n\n${researchCompletions
          .map((rc) => {
            const lines: string[] = [`### ${rc.label}`];
            if (rc.summary) lines.push(`**Key finding:** ${rc.summary}`);
            if (rc.main_answer) {
              const excerpt =
                rc.main_answer.length > 800
                  ? rc.main_answer.slice(0, 800).replace(/\s+\S*$/, "") + "…"
                  : rc.main_answer;
              lines.push(excerpt);
            } else if (rc.sections?.length) {
              for (const s of rc.sections.slice(0, 3)) {
                lines.push(
                  `**${s.heading}:** ${s.body.length > 400 ? s.body.slice(0, 400).replace(/\s+\S*$/, "") + "…" : s.body}`
                );
              }
            }
            return lines.join("\n\n");
          })
          .join("\n\n---\n\n")}`
      : "";

  const userContent = `## Decision being analysed

**Situation:** ${first.intake.situation}
**Constraints:** ${first.intake.constraints}
**Posture:** ${first.intake.posture}${first.intake.posture === "pressure_test" && "leaning_direction" in first.intake ? ` · Leaning toward: ${(first.intake as { leaning_direction: string }).leaning_direction}` : ""}

---

${entries.map(formatRunForPrompt).join("\n\n---\n\n")}${researchSection}

---

## JSON output rules for provider attribution
In **every** consensus, majority_view, and minority_opinions item, the \`providers\` array must contain **only** these exact strings (verbatim spelling and capitalization), matching the ## headers above:
${entries.map((e) => `- ${runProviderLabel(e.run.llm_provider)}`).join("\n")}
- For **minority_opinions**, each item must include **exactly one** string: the model that alone raised that point. Do not omit \`providers\` or use aliases like "Google", "Claude", or "GPT" — use the labels listed above.

---

Compare these ${entries.length} analyses. Identify consensus, majority views, and minority opinions across the models.${researchCompletions.length > 0 ? " Incorporate relevant research findings where they add signal." : ""}`;

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userContent },
  ];
}

interface RawSynthesisOutput {
  overall_summary?: string;
  consensus?: Array<{ area?: string; description?: string; providers?: string[] }>;
  majority_view?: Array<{ area?: string; description?: string; providers?: string[] }>;
  minority_opinions?: Array<{ area?: string; description?: string; providers?: string[] }>;
}

function parseSynthesisOutput(parsed: unknown, entries: RunEntry[]): ProviderSynthesis {
  const raw = (parsed && typeof parsed === "object" ? parsed : {}) as RawSynthesisOutput;
  const totalProviders = entries.length;

  const allowedLabels = new Set(entries.map((e) => runProviderLabel(e.run.llm_provider)));

  function canonicalProviderLabels(rawProviders: string[] | undefined): LLMProviderName[] {
    const out: string[] = [];
    for (const p of rawProviders ?? []) {
      const trimmed = String(p).trim();
      let label = normalizeSynthesisProviderLabel(trimmed);
      if (!label && allowedLabels.has(trimmed)) label = trimmed;
      if (!label) {
        const sl = trimmed.toLowerCase();
        if (sl === "openai" || sl === "anthropic" || sl === "gemini") {
          const L = runProviderLabel(sl as LLMProviderName);
          if (allowedLabels.has(L)) label = L;
        }
      }
      if (label && allowedLabels.has(label) && !out.includes(label)) out.push(label);
    }
    return out as LLMProviderName[];
  }

  function toPoints(items: RawSynthesisOutput["consensus"]): SynthesisPoint[] {
    return (items ?? []).map((item) => ({
      area: item.area?.trim() ?? "",
      description: item.description?.trim() ?? "",
      providers: canonicalProviderLabels(item.providers),
    }));
  }

  const rawConsensus = toPoints(raw.consensus);
  const rawMajority = toPoints(raw.majority_view);

  // Move any majority_view items where all providers are cited into consensus
  const promotedToConsensus: SynthesisPoint[] = [];
  const trueMajority: SynthesisPoint[] = [];
  for (const point of rawMajority) {
    if (point.providers.length >= totalProviders) {
      promotedToConsensus.push(point);
    } else {
      trueMajority.push(point);
    }
  }

  return {
    generated_at: new Date().toISOString(),
    run_ids: entries.map((e) => e.run.run_id),
    providers: entries.map((e) => e.run.llm_provider ?? "openai"),
    has_drafts: entries.some((e) => e.isDraft),
    overall_summary: raw.overall_summary?.trim() ?? "",
    consensus: [...rawConsensus, ...promotedToConsensus],
    majority_view: trueMajority,
    minority_opinions: toPoints(raw.minority_opinions),
  };
}

/**
 * Prepare runs for synthesis: pick the best available lens outputs per run.
 * Complete runs use final lens_outputs; others use lens_outputs_first_draft.
 */
export function prepareRunEntries(runs: DecisionRunResult[]): RunEntry[] {
  return runs.map((run) => {
    const isDraft = run.status !== "complete";
    const lensOutputs = isDraft
      ? (run.lens_outputs_first_draft ?? run.lens_outputs ?? [])
      : (run.lens_outputs ?? []);
    const brief = isDraft ? run.decision_brief_first_draft : run.decision_brief;
    return { run, isDraft, lensOutputs, brief };
  });
}

export async function runProviderSynthesis(runs: DecisionRunResult[]): Promise<ProviderSynthesis> {
  if (runs.length < 2) {
    throw new Error("At least 2 runs are required for synthesis");
  }

  const entries = prepareRunEntries(runs);
  const messages = buildSynthesisPrompt(entries);

  const response = await anthropic.run(messages, {
    schema: SYNTHESIS_SCHEMA,
    temperature: 0.4,
    maxTokens: 2048,
  });

  if (!response.parsed) {
    throw new Error("Synthesis did not return valid structured output");
  }

  return parseSynthesisOutput(response.parsed, entries);
}
