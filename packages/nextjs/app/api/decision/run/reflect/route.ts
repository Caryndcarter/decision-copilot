import { NextRequest, NextResponse } from "next/server";
import { getRun } from "@/lib/db/runs";
import { getClient } from "@/llm";
import type { DecisionRunResult } from "@/types/decision";

/**
 * Build a summary of the run for the LLM to evaluate
 */
function buildReflectionContext(run: DecisionRunResult): string {
  const parts: string[] = [];

  parts.push("## Decision context");
  parts.push(`Situation: ${run.intake.situation}`);
  parts.push(`Constraints: ${run.intake.constraints}`);
  parts.push(`Posture: ${run.intake.posture}`);
  if (run.intake.posture === "pressure_test" && run.intake.leaning_direction) {
    parts.push(`Leaning toward: ${run.intake.leaning_direction}`);
  }
  if (run.intake.knowns_assumptions) {
    parts.push(`What they know/assume: ${run.intake.knowns_assumptions}`);
  }
  if (run.intake.unknowns) {
    parts.push(`What they don't know: ${run.intake.unknowns}`);
  }

  if (run.lens_outputs?.length) {
    parts.push("\n## Analysis lenses");
    for (const lens of run.lens_outputs) {
      parts.push(`\n### ${lens.lens.charAt(0).toUpperCase() + lens.lens.slice(1)} lens`);
      parts.push(`Confidence: ${lens.confidence}`);

      if (lens.lens === "risk") {
        const r = lens as { top_risks?: string[] };
        if (r.top_risks?.length) parts.push("Top risks: " + r.top_risks.join("; "));
      }
      if (lens.lens === "reversibility") {
        const rev = lens as { irreversible_steps?: string[]; safe_to_try_first?: string[] };
        if (rev.irreversible_steps?.length) parts.push("Irreversible steps: " + rev.irreversible_steps.join("; "));
        if (rev.safe_to_try_first?.length) parts.push("Safe to try first: " + rev.safe_to_try_first.join("; "));
      }
      if (lens.lens === "people") {
        const p = lens as { stakeholder_impacts?: { stakeholder: string; impact: string; sentiment: string }[]; execution_risks?: string[] };
        if (p.stakeholder_impacts?.length) parts.push("Stakeholder impacts: " + p.stakeholder_impacts.map((s) => `${s.stakeholder} (${s.sentiment}): ${s.impact}`).join("; "));
        if (p.execution_risks?.length) parts.push("Execution risks: " + p.execution_risks.join("; "));
      }

      if (lens.assumptions_detected?.length) parts.push("Assumptions: " + lens.assumptions_detected.join("; "));
      if (lens.blind_spots?.length) parts.push("Blind spots: " + lens.blind_spots.map((b) => `${b.area}: ${b.description}`).join("; "));
      if (lens.tradeoffs?.length) parts.push("Tradeoffs: " + lens.tradeoffs.map((t) => `${t.option}`).join("; "));
    }
  }

  if (run.decision_brief) {
    parts.push("\n## Decision brief");
    parts.push(`Title: ${run.decision_brief.title}`);
    parts.push(`Summary: ${run.decision_brief.summary}`);
    parts.push(`Recommendation: ${run.decision_brief.recommendation}`);
    if (run.decision_brief.key_considerations?.length) {
      parts.push("Key considerations: " + run.decision_brief.key_considerations.join("; "));
    }
    if (run.decision_brief.next_steps?.length) {
      parts.push("Next steps: " + run.decision_brief.next_steps.join("; "));
    }
  }

  return parts.join("\n");
}

const REFLECTION_SYSTEM_PROMPT = `You are reviewing a completed decision analysis. Your task is to determine if the analysis would meaningfully benefit from a different format or additional sections.

Consider whether adding sections like these would provide genuine value:
- Timeline or milestones (for time-sensitive decisions)
- Cost breakdown (for financial decisions)
- Stakeholder communication plan (for decisions affecting many people)
- Risk mitigation playbook (for high-risk decisions)
- Success metrics (for measurable outcomes)
- Contingency plans (for uncertain situations)
- Comparison matrix (for decisions between options)

Rules:
1. Only suggest a format change if it would MEANINGFULLY improve the analysis
2. Do not suggest changes just to add content — the current format may be sufficient
3. Be specific about what you'd add and why it helps THIS decision
4. Most analyses do NOT need format changes — only suggest when genuinely valuable

If you believe a format change would help, respond with EXACTLY this format:
[SUGGEST_FORMAT: <brief description of what you'd add and why>]

If the current format is sufficient, respond with EXACTLY:
[NO_SUGGESTION]

Do not include any other text in your response.`;

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = await request.json();
    const { run_id } = body as { run_id?: string };

    if (!run_id?.trim()) {
      return NextResponse.json({ error: "run_id is required" }, { status: 400 });
    }

    const run = await getRun(run_id.trim());
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    // Only reflect on complete runs
    if (run.status !== "complete") {
      return NextResponse.json({ suggestion: null, reason: "Run not complete" });
    }

    // Don't suggest if variants already exist
    if (run.variants?.length) {
      return NextResponse.json({ suggestion: null, reason: "Variants already exist" });
    }

    const context = buildReflectionContext(run);
    const messages = [
      { role: "system" as const, content: REFLECTION_SYSTEM_PROMPT },
      { role: "user" as const, content: `Here is the completed analysis:\n\n${context}\n\nShould this analysis have a different format or additional sections?` },
    ];

    const client = getClient(run.llm_provider ?? "openai");
    const response = await client.run(messages, { temperature: 0.3, maxTokens: 256 });

    const content = response.content.trim();

    // Parse the response
    if (content.includes("[NO_SUGGESTION]")) {
      return NextResponse.json({ suggestion: null });
    }

    const match = content.match(/\[SUGGEST_FORMAT:\s*([\s\S]+?)\]/);
    if (match) {
      return NextResponse.json({ suggestion: match[1].trim() });
    }

    // Fallback: if response doesn't match expected format, treat as no suggestion
    console.warn("Reflect endpoint: unexpected response format", content);
    return NextResponse.json({ suggestion: null });

  } catch (error) {
    console.error("Reflect endpoint error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
