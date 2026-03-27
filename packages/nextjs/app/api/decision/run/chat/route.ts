import { NextRequest, NextResponse } from "next/server";
import { getRun, replaceRun } from "@/lib/db/runs";
import { getClient } from "@/llm";
import type { DecisionRunResult, LensQuestion, DecisionBrief, ProviderSynthesis } from "@/types/decision";

/** Optional override so chat can use current questions/answers (e.g. sidebar edits only in sessionStorage) */
interface ClarificationContextOverride {
  questions: LensQuestion[];
  answers: Record<string, string | number | boolean>;
}

function buildRunContext(
  result: DecisionRunResult,
  clarificationOverride?: ClarificationContextOverride,
  synthesis?: ProviderSynthesis
): string {
  const parts: string[] = [];

  parts.push("## Decision context");
  parts.push(`Situation: ${result.intake.situation}`);
  parts.push(`Constraints: ${result.intake.constraints}`);
  parts.push(`Posture: ${result.intake.posture}`);
  if (result.intake.leaning_direction) {
    parts.push(`Leaning toward: ${result.intake.leaning_direction}`);
  }

  if (result.lens_outputs?.length) {
    parts.push("\n## Lens analysis");
    for (const lens of result.lens_outputs) {
      if (lens.lens === "risk") {
        const r = lens as { top_risks?: string[]; assumptions_detected?: string[]; blind_spots?: { area: string; description: string }[]; tradeoffs?: { option: string; upside: string; downside: string }[]; remaining_uncertainty?: string[] };
        if (r.top_risks?.length) parts.push("Top risks: " + r.top_risks.join("; "));
        if (r.assumptions_detected?.length) parts.push("Assumptions: " + r.assumptions_detected.join("; "));
        if (r.blind_spots?.length) parts.push("Blind spots: " + r.blind_spots.map((b) => `${b.area}: ${b.description}`).join("; "));
        if (r.tradeoffs?.length) parts.push("Tradeoffs: " + r.tradeoffs.map((t) => `${t.option} (upside: ${t.upside}, downside: ${t.downside})`).join("; "));
        if (r.remaining_uncertainty?.length) parts.push("Remaining uncertainty: " + r.remaining_uncertainty.join("; "));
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
    }
  }

  if (result.decision_brief) {
    parts.push("\n## Decision brief");
    parts.push(`Summary: ${result.decision_brief.summary}`);
    parts.push(`Recommendation: ${result.decision_brief.recommendation}`);
    if (result.decision_brief.key_considerations?.length) {
      parts.push("Key considerations: " + result.decision_brief.key_considerations.join("; "));
    }
    if (result.decision_brief.next_steps?.length) {
      parts.push("Next steps: " + result.decision_brief.next_steps.join("; "));
    }
    // Include custom sections (from variants or format changes)
    if (result.decision_brief.custom_sections?.length) {
      for (const section of result.decision_brief.custom_sections) {
        parts.push(`\n### ${section.heading}`);
        parts.push(section.content);
      }
    }
  }

  const questions = clarificationOverride?.questions ?? result.clarification_questions ?? [];
  if (questions.length > 0) {
    parts.push("\n## Follow-up questions (from the analysis)");
    questions.forEach((q, i) => {
      parts.push(`${i + 1}. [${q.lens}] ${q.question_text}`);
    });
  }

  if (clarificationOverride?.answers && Object.keys(clarificationOverride.answers).length > 0 && questions.length > 0) {
    parts.push("\n## User's answers to follow-up questions (current)");
    questions.forEach((q, i) => {
      const key = `${q.lens}-${q.question_id}`;
      const raw = clarificationOverride.answers[key];
      if (raw === undefined) return;
      const answer =
        typeof raw === "boolean"
          ? raw
            ? "Yes"
            : "No"
          : String(raw);
      parts.push(`${i + 1}. ${q.question_text}: ${answer}`);
    });
  } else if (result.clarifications?.length) {
    const last = result.clarifications[result.clarifications.length - 1];
    if (last.answers?.length) {
      parts.push("\n## User's answers to follow-up questions");
      last.answers.forEach((a, i) => {
        const q = result.clarification_questions?.find(
          (cq) => cq.question_id === a.question_id && cq.lens === a.lens
        );
        const qText = q?.question_text ?? `(${a.lens})`;
        const answer =
          typeof a.answer === "boolean"
            ? a.answer
              ? "Yes"
              : "No"
            : String(a.answer);
        parts.push(`${i + 1}. ${qText}: ${answer}`);
      });
    }
  }

  if (synthesis) {
    parts.push("\n## Cross-provider synthesis");
    parts.push(`Providers compared: ${synthesis.providers.join(", ")}`);
    parts.push(`Summary: ${synthesis.overall_summary}`);
    if (synthesis.consensus.length) {
      parts.push("Consensus points (all providers agree):");
      synthesis.consensus.forEach((p) => parts.push(`- ${p.area}: ${p.description}`));
    }
    if (synthesis.majority_view.length) {
      parts.push("Majority view (most providers):");
      synthesis.majority_view.forEach((p) => parts.push(`- ${p.area}: ${p.description}`));
    }
    if (synthesis.minority_opinions.length) {
      parts.push("Minority opinions (one provider only):");
      synthesis.minority_opinions.forEach((p) => parts.push(`- ${p.area} [${p.providers.join(", ")}]: ${p.description}`));
    }
  }

  return parts.join("\n");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = await request.json();
    const {
      run_id,
      messages = [],
      newMessage,
      clarification_questions,
      clarification_answers,
      variant_id,
      decision_brief_override,
      synthesis,
    } = body as {
      run_id?: string;
      messages?: { role: "user" | "assistant"; content: string }[];
      newMessage?: string;
      clarification_questions?: LensQuestion[];
      clarification_answers?: Record<string, string | number | boolean>;
      variant_id?: string;
      /** Client can pass current brief to ensure LLM sees latest edits (not just DB state) */
      decision_brief_override?: DecisionBrief;
      synthesis?: ProviderSynthesis;
    };

    if (!run_id?.trim()) {
      return NextResponse.json({ error: "run_id is required" }, { status: 400 });
    }
    if (!newMessage?.trim()) {
      return NextResponse.json({ error: "newMessage is required" }, { status: 400 });
    }

    const run = await getRun(run_id.trim());
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    // If viewing a variant, use its lens_outputs and decision_brief for context
    let contextRun = run;
    if (variant_id?.trim()) {
      const variant = run.variants?.find((v) => v.variant_id === variant_id.trim());
      if (variant) {
        contextRun = {
          ...run,
          lens_outputs: variant.lens_outputs,
          decision_brief: variant.decision_brief,
        };
      }
    }

    // If client passed a brief override (with latest edits), use it
    if (decision_brief_override) {
      contextRun = {
        ...contextRun,
        decision_brief: decision_brief_override,
      };
    }

    const clarificationOverride =
      clarification_questions?.length && clarification_answers && Object.keys(clarification_answers).length > 0
        ? { questions: clarification_questions, answers: clarification_answers }
        : undefined;
    const context = buildRunContext(contextRun, clarificationOverride, synthesis);

    // Allow format suggestions when run is complete or pending_brief
    const formatSuggestionInstruction = (run.status === "complete" || run.status === "pending_brief")
      ? `

When the user asks to add a section, view, or format change (e.g. timeline, cost breakdown, milestones, comparison table):
1. First describe in 1–3 sentences what you would add and why it would help (e.g. "I'll add a timeline section that shows key milestones and target dates so you can see the sequence of steps." or "A cost breakdown by phase would clarify where the main spend falls."). The user should see this description before deciding to create the variant.
2. Then on a new line include exactly: [SUGGEST_FORMAT: <one short phrase for the format instruction, e.g. "Timeline of key milestones" or "Cost breakdown by phase">]
Do not respond with only "Good suggestion" or only the format marker. For any other questions, do not include [SUGGEST_FORMAT].`
      : "";

    const systemContent = `You are a helpful assistant for someone reviewing a decision analysis. Use ONLY the following context about their decision and analysis to answer their questions. Be concise and direct. If they ask something outside this context, say so and offer to focus on what's in the analysis.${formatSuggestionInstruction}

${context}`;

    const chatMessages: { role: "system" | "user" | "assistant"; content: string }[] = [
      { role: "system", content: systemContent },
      ...messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user", content: newMessage.trim() },
    ];

    const client = getClient(run.llm_provider ?? "openai");
    const response = await client.run(chatMessages, { temperature: 0.5, maxTokens: 1024 });

    const updatedMessages = [
      ...(run.chat_messages ?? []),
      { role: "user" as const, content: newMessage.trim() },
      { role: "assistant" as const, content: response.content },
    ];
    await replaceRun(run_id.trim(), { ...run, chat_messages: updatedMessages });

    return NextResponse.json({ content: response.content });
  } catch (error) {
    console.error("Decision run chat error:", error);
    const message = error instanceof Error ? error.message : "";
    if (message.includes("API_KEY") && message.includes("not set")) {
      return NextResponse.json(
        {
          error:
            "The AI provider for this run is not configured. Add the required API key to your .env (e.g. ANTHROPIC_API_KEY or OPENAI_API_KEY).",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: message || "Internal server error" },
      { status: 500 }
    );
  }
}
