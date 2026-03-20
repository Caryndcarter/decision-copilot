/**
 * Cross-Provider Synthesis Lens
 *
 * Compares analyses from multiple LLM providers for the same decision + posture,
 * identifying consensus, majority views, and minority opinions.
 *
 * Always uses Anthropic (claude-sonnet-4-6) — it has the large context window
 * and reasoning depth needed for this task, and is always available.
 *
 * SERVER-ONLY: Do not import from client/UI code.
 */

import "server-only";
import { anthropic } from "@/llm/anthropic";
import type { LLMMessage } from "@/llm/types";
import type {
  DecisionRunResult,
  ProviderSynthesis,
  SynthesisPoint,
  LLMProviderName,
} from "@/types/decision";

const SYNTHESIS_SCHEMA = {
  type: "object",
  properties: {
    overall_summary: {
      type: "string",
      description:
        "2–4 sentence narrative summarising what the AI models collectively found, noting the general level of agreement.",
    },
    consensus: {
      type: "array",
      description: "Points that all (or nearly all) providers agree on. Include 2–6 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string", description: "Short label for this consensus point (e.g. 'Timeline risk')" },
          description: { type: "string", description: "What the models agree on and why it matters" },
          providers: {
            type: "array",
            items: { type: "string" },
            description: "Provider names that raised this point",
          },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
    majority_view: {
      type: "array",
      description: "Points raised by more than half but not all providers. Include 0–4 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          description: { type: "string" },
          providers: { type: "array", items: { type: "string" } },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
    minority_opinions: {
      type: "array",
      description:
        "Points raised by only one provider that the others missed or downplayed. These are the most interesting — they may catch something unique. Include 0–4 items.",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          description: { type: "string" },
          providers: { type: "array", items: { type: "string" } },
        },
        required: ["area", "description", "providers"],
        additionalProperties: false,
      },
    },
  },
  required: ["overall_summary", "consensus", "majority_view", "minority_opinions"],
  additionalProperties: false,
} as const;

function providerLabel(provider: LLMProviderName | undefined): string {
  if (provider === "anthropic") return "Anthropic";
  if (provider === "gemini") return "Google Gemini";
  return "OpenAI";
}

function formatRunForPrompt(run: DecisionRunResult): string {
  const label = providerLabel(run.llm_provider);
  const lines: string[] = [`## ${label}`];

  if (run.decision_brief) {
    lines.push(`**Recommendation:** ${run.decision_brief.recommendation}`);
    if (run.decision_brief.key_considerations?.length) {
      lines.push(`**Key considerations:**\n${run.decision_brief.key_considerations.map((c) => `- ${c}`).join("\n")}`);
    }
  }

  for (const out of run.lens_outputs) {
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

function buildSynthesisPrompt(runs: DecisionRunResult[]): LLMMessage[] {
  const first = runs[0];
  const providerNames = runs.map((r) => providerLabel(r.llm_provider)).join(", ");

  const systemPrompt = `You are a meta-analyst comparing decision analyses produced by different AI models (${providerNames}).

Your job is to identify:
- **Consensus**: what all (or nearly all) models agree on — high-confidence signals
- **Majority view**: what most but not all models say — worth noting
- **Minority opinions**: what only one model raised — potentially the most valuable, as it may catch something the others missed

Be specific. Reference the actual content of each analysis. Do not pad with generalities.`;

  const userContent = `## Decision being analysed

**Situation:** ${first.intake.situation}
**Constraints:** ${first.intake.constraints}
**Posture:** ${first.intake.posture}${first.intake.posture === "pressure_test" && "leaning_direction" in first.intake ? ` · Leaning toward: ${(first.intake as { leaning_direction: string }).leaning_direction}` : ""}

---

${runs.map(formatRunForPrompt).join("\n\n---\n\n")}

---

Compare these ${runs.length} analyses. Identify consensus, majority views, and minority opinions across the models.`;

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

function parseSynthesisOutput(parsed: unknown, runs: DecisionRunResult[]): ProviderSynthesis {
  const raw = (parsed && typeof parsed === "object" ? parsed : {}) as RawSynthesisOutput;

  function toPoints(items: RawSynthesisOutput["consensus"]): SynthesisPoint[] {
    return (items ?? []).map((item) => ({
      area: item.area?.trim() ?? "",
      description: item.description?.trim() ?? "",
      providers: (item.providers ?? []) as LLMProviderName[],
    }));
  }

  return {
    generated_at: new Date().toISOString(),
    run_ids: runs.map((r) => r.run_id),
    providers: runs.map((r) => r.llm_provider ?? "openai"),
    overall_summary: raw.overall_summary?.trim() ?? "",
    consensus: toPoints(raw.consensus),
    majority_view: toPoints(raw.majority_view),
    minority_opinions: toPoints(raw.minority_opinions),
  };
}

export async function runProviderSynthesis(runs: DecisionRunResult[]): Promise<ProviderSynthesis> {
  if (runs.length < 2) {
    throw new Error("At least 2 runs are required for synthesis");
  }

  const messages = buildSynthesisPrompt(runs);

  const response = await anthropic.run(messages, {
    schema: SYNTHESIS_SCHEMA,
    temperature: 0.4,
    maxTokens: 2048,
  });

  if (!response.parsed) {
    throw new Error("Synthesis did not return valid structured output");
  }

  return parseSynthesisOutput(response.parsed, runs);
}
