/**
 * Decision Brief Synthesis
 *
 * Produces a short title, summary, recommendation, and next steps from
 * intake and lens outputs (and optional clarifications). SERVER-ONLY.
 */

import "server-only";
import { getClient } from "@/llm";
import type { LLMMessage, LLMProvider } from "@/llm/types";
import type {
  DecisionIntake,
  DecisionBrief,
  LensOutput,
  Clarification,
} from "@/types/decision";

const BRIEF_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description:
        "Short, contextual title for the brief (e.g. 'Recommendation: Proceed with DB switch after staging')",
    },
    summary: {
      type: "string",
      description:
        "2-4 sentence synthesis of the situation and analysis for a busy reader",
    },
    recommendation: {
      type: "string",
      description: "Clear recommendation: what the decision-maker should do next",
    },
    key_considerations: {
      type: "array",
      items: { type: "string" },
      description: "3-7 bullet-worthy considerations to keep in mind",
    },
    next_steps: {
      type: "array",
      items: { type: "string" },
      description: "3-7 concrete, actionable next steps the decision-maker can take (required; do not leave empty)",
      minItems: 1,
    },
    custom_sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          heading: { type: "string", description: "Section heading" },
          content: { type: "string", description: "Section content (can use markdown)" },
        },
        required: ["heading", "content"],
        additionalProperties: false,
      },
      description: "Additional sections requested via format instruction (only include when format_instruction is provided)",
    },
  },
  required: ["title", "summary", "recommendation", "key_considerations", "next_steps", "custom_sections"],
  additionalProperties: false,
} as const;

function formatLensOutputs(lensOutputs: LensOutput[]): string {
  const parts: string[] = [];
  for (const out of lensOutputs) {
    if (out.lens === "risk") {
      parts.push(`### Risk lens\n- Top risks: ${(out.top_risks ?? []).join("; ")}`);
      if (out.assumptions_detected?.length)
        parts.push(`- Assumptions: ${out.assumptions_detected.join("; ")}`);
      if (out.blind_spots?.length)
        parts.push(
          `- Blind spots: ${out.blind_spots.map((b) => `${b.area}: ${b.description}`).join("; ")}`
        );
      if (out.tradeoffs?.length)
        parts.push(
          `- Tradeoffs: ${out.tradeoffs.map((t) => `${t.option} (↑ ${t.upside}, ↓ ${t.downside})`).join("; ")}`
        );
      if (out.remaining_uncertainty?.length)
        parts.push(`- Remaining uncertainty: ${out.remaining_uncertainty.join("; ")}`);
    } else if (out.lens === "reversibility") {
      parts.push(
        `### Reversibility lens\n- Irreversible steps: ${(out.irreversible_steps ?? []).join("; ")}`
      );
      if (out.safe_to_try_first?.length)
        parts.push(`- Safe to try first: ${out.safe_to_try_first.join("; ")}`);
      if (out.assumptions_detected?.length)
        parts.push(`- Assumptions: ${out.assumptions_detected.join("; ")}`);
      if (out.tradeoffs?.length)
        parts.push(
          `- Tradeoffs: ${out.tradeoffs.map((t) => `${t.option} (↑ ${t.upside}, ↓ ${t.downside})`).join("; ")}`
        );
    } else if (out.lens === "people") {
      parts.push(
        `### People lens\n- Stakeholder impacts: ${(out.stakeholder_impacts ?? []).map((s) => `${s.stakeholder} (${s.sentiment}): ${s.impact}`).join("; ")}`
      );
      if (out.execution_risks?.length)
        parts.push(`- Execution risks: ${out.execution_risks.join("; ")}`);
      if (out.assumptions_detected?.length)
        parts.push(`- Assumptions: ${out.assumptions_detected.join("; ")}`);
      if (out.tradeoffs?.length)
        parts.push(
          `- Tradeoffs: ${out.tradeoffs.map((t) => `${t.option} (↑ ${t.upside}, ↓ ${t.downside})`).join("; ")}`
        );
    }
  }
  return parts.join("\n");
}

function formatClarifications(clarifications: Clarification[]): string {
  if (!clarifications.length) return "";
  const lines = clarifications.flatMap((c) =>
    c.answers.map((a) => {
      let text: string;
      if (a.answer === "unknown") text = "unknown (user didn't know)";
      else if (a.answer_type === "percentage" && typeof a.answer === "number") text = `${a.answer}%`;
      else text = String(a.answer);
      return `- ${a.question_id} (${a.lens}): ${text}`;
    })
  );
  return `\n\n## Follow-up answers from the user\n${lines.join("\n")}`;
}

export function buildBriefPrompt(
  intake: DecisionIntake,
  lensOutputs: LensOutput[],
  clarifications: Clarification[] = [],
  formatInstruction?: string
): LLMMessage[] {
  const lensBlock = formatLensOutputs(lensOutputs);
  const clarBlock = formatClarifications(clarifications);

  const baseInstructions = `You are a decision coach. Given a decision context and analyses from risk and reversibility lenses, produce a brief decision brief.

Output (all fields required; do not leave any array empty):
- title: A short, contextual title (e.g. "Recommendation: Proceed with DB switch after staging" or "Exploring database migration options"). Not generic like "Decision brief".
- summary: 2-4 sentences that synthesize the situation and the key findings for a busy reader.
- recommendation: One clear sentence on what the decision-maker should do next.
- key_considerations: 3-7 short items to keep in mind.
- next_steps: 3-7 concrete, actionable next steps the decision-maker can take (required; always provide at least 3).`;

  const formatInstructionBlock = formatInstruction
    ? `

IMPORTANT - Format customization requested (this is the ONLY type of extra section to add):
${formatInstruction}

Add exactly ONE entry to "custom_sections" that matches the request above. Do NOT add any other sections: no timeline unless a timeline was requested, no cost breakdown unless cost was requested, no risk playbook unless that was requested. Only the section that matches the instruction above. Each entry must have "heading" and "content" (substantive text specific to this decision; use markdown for lists). Empty or placeholder content is not acceptable.`
    : "";

  const systemPrompt = `${baseInstructions}${formatInstructionBlock}

Be specific to this decision. Avoid generic advice. Use the lens analyses and any user follow-up answers.`;

  const userContent = `## Decision context

**Situation:** ${intake.situation}

**Constraints:** ${intake.constraints}

**Posture:** ${intake.posture}${intake.leaning_direction ? ` · Leaning toward: ${intake.leaning_direction}` : ""}
${intake.knowns_assumptions ? `\n**Knowns/assumptions:** ${intake.knowns_assumptions}` : ""}
${intake.unknowns ? `\n**Unknowns:** ${intake.unknowns}` : ""}

## Lens analyses

${lensBlock}
${clarBlock}

Produce the decision brief (title, summary, recommendation, key_considerations, next_steps${formatInstruction ? ", custom_sections" : ""}).`;

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userContent },
  ];
}

interface RawBriefOutput {
  title?: string;
  summary?: string;
  recommendation?: string;
  key_considerations?: string[] | unknown[];
  next_steps?: string[] | unknown[];
  keyConsiderations?: string[] | unknown[];
  nextSteps?: string[] | unknown[];
  custom_sections?: Array<{ heading?: string; content?: string }>;
}

function normalizeStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim());
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\n+/)
      .map((s) => s.replace(/^[\s\-*•]+/, "").trim())
      .filter(Boolean);
  }
  return [];
}

function parseBriefOutput(parsed: unknown, generated_at: string): DecisionBrief {
  const raw = (parsed && typeof parsed === "object" ? parsed : {}) as RawBriefOutput;
  const key_considerations = normalizeStringArray(
    raw.key_considerations ?? raw.keyConsiderations
  );
  const next_steps = normalizeStringArray(raw.next_steps ?? raw.nextSteps);

  // Parse custom sections if present
  const custom_sections = raw.custom_sections
    ?.filter((s) => s.heading?.trim() && s.content?.trim())
    .map((s) => ({
      heading: s.heading!.trim(),
      content: s.content!.trim(),
    }));

  return {
    title: raw.title?.trim() || "Decision brief",
    generated_at,
    summary: raw.summary?.trim() || "",
    recommendation: raw.recommendation?.trim() || "",
    key_considerations,
    next_steps,
    ...(custom_sections?.length ? { custom_sections } : {}),
  };
}

export async function runBriefSynthesis(
  intake: DecisionIntake,
  lensOutputs: LensOutput[],
  clarifications: Clarification[] = [],
  provider: LLMProvider = "openai",
  formatInstruction?: string
): Promise<DecisionBrief> {
  const messages = buildBriefPrompt(intake, lensOutputs, clarifications, formatInstruction);

  const response = await getClient(provider).run(messages, {
    schema: BRIEF_OUTPUT_SCHEMA,
    temperature: 0.5,
    maxTokens: formatInstruction ? 2048 : 1024, // More tokens when custom sections requested
  });

  if (!response.parsed) {
    throw new Error("Brief synthesis did not return valid structured output");
  }

  const generated_at = new Date().toISOString();
  return parseBriefOutput(response.parsed, generated_at);
}
