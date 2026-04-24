import { NextRequest, NextResponse } from "next/server";
import { getRun, getRunsByDecisionId, replaceRun } from "@/lib/db/runs";
import { canonicalRunsForUnifiedBriefDecision } from "@/lib/best-of-worlds-incomplete";
import { runHasAnalysisForUnifiedBrief } from "@/lib/unified-brief-eligibility";
import { buildBestOfWorldsSourceUserContent } from "@/lenses/brief";
import { getClient } from "@/llm";
import type { LLMMessage } from "@/llm/types";
import type { DecisionBrief, DecisionRunResult } from "@/types/decision";

export const maxDuration = 60;

/** Leave headroom for brief + instructions + chat history inside model context. */
const MAX_SOURCE_CHARS = 92_000;

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

function formatUnifiedBriefForPrompt(b: DecisionBrief): string {
  const lines: string[] = [];
  lines.push(`# ${b.title || "Unified decision brief"}`);
  if (b.generated_at) lines.push(`Generated (ISO): ${b.generated_at}`);
  lines.push("\n## Summary\n" + truncate(b.summary ?? "", 6000));
  lines.push("\n## Recommendation\n" + truncate(b.recommendation ?? "", 2500));
  if (b.key_considerations?.length) {
    lines.push("\n## Key considerations\n" + b.key_considerations.map((k) => `- ${k}`).join("\n"));
  }
  if (b.next_steps?.length) {
    lines.push("\n## Next steps\n" + b.next_steps.map((n, i) => `${i + 1}. ${n}`).join("\n"));
  }
  if (b.custom_sections?.length) {
    lines.push("\n## Extra sections");
    for (const s of b.custom_sections) {
      if (!s.heading?.trim()) continue;
      lines.push(`\n### ${s.heading.trim()}`);
      lines.push(truncate(s.content ?? "", 4000));
    }
  }
  return lines.join("\n");
}

async function buildUnifiedBriefChatSystemPrompt(anchor: DecisionRunResult, brief: DecisionBrief): Promise<string> {
  const allRuns = await getRunsByDecisionId(anchor.decision_id);
  const canonical = canonicalRunsForUnifiedBriefDecision(allRuns, { preferRunId: anchor.run_id });
  const eligible = canonical.filter(runHasAnalysisForUnifiedBrief);

  let source =
    eligible.length > 0
      ? buildBestOfWorldsSourceUserContent(anchor, eligible)
      : "(No runs with analysis were found for this decision; raw merge inputs are unavailable.)";

  if (source.length > MAX_SOURCE_CHARS) {
    source =
      source.slice(0, MAX_SOURCE_CHARS - 220).replace(/\s+\S*$/, "") +
      "\n\n[…Source material truncated for chat context limits—earlier sections are preserved. Ask a narrower question (e.g. one provider run) if you need a specific quote.…]\n";
  }

  const briefBlock = formatUnifiedBriefForPrompt(brief);

  return `You are Claude (Anthropic). The user is discussing their **unified decision brief** (first section below) that was produced by merging every eligible provider/posture run, research, and variants on this decision.

You have two layers of context:

1. **Unified brief** — the executive synthesis. This is the primary “what we recommend” view.
2. **Raw synthesis inputs** — the **same merged payload** used to generate that brief: anchor decision context, clarification answers, each **Run: {Provider} · {Posture}** block with lens extracts and that run’s brief excerpts, plus merged research and variants. When the user asks what **Gemini**, **OpenAI**, or **Anthropic** contributed specifically, or wants wording / framing from a given model, **quote or paraphrase from the matching run block** and name the provider · posture from the heading. If something only appears in a run block and not in the unified brief, say so explicitly.

Rules:
- Prefer the **raw run blocks** for provider-specific nuance; use the **unified brief** for the consolidated recommendation unless the question is about synthesis choices or omissions.
- If source material was truncated (note in the raw section), say so honestly.
- Do not browse the web or use tools. Markdown is fine.

## Unified brief

${briefBlock}

---

## Raw inputs used to create the unified brief (same construction as synthesis)

${source}`;
}

/**
 * POST /api/decision/run/unified-brief-chat
 * Body: { run_id, messages?: {role,user|assistant,content}[], newMessage: string }
 * Always uses Anthropic. Persists turns on unified_brief_chat_messages.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      run_id?: string;
      messages?: { role: "user" | "assistant"; content: string }[];
      newMessage?: string;
    };

    const run_id = typeof body.run_id === "string" ? body.run_id.trim() : "";
    const newMessage = typeof body.newMessage === "string" ? body.newMessage.trim() : "";
    const messages = Array.isArray(body.messages) ? body.messages : [];

    if (!run_id) {
      return NextResponse.json({ error: "run_id is required" }, { status: 400 });
    }
    if (!newMessage) {
      return NextResponse.json({ error: "newMessage is required" }, { status: 400 });
    }
    if (newMessage.length > 12_000) {
      return NextResponse.json({ error: "Message is too long" }, { status: 400 });
    }

    const run = await getRun(run_id);
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    const brief = run.decision_brief_best_of_worlds;
    if (!brief) {
      return NextResponse.json(
        { error: "Generate a unified brief on this page before starting chat." },
        { status: 400 }
      );
    }

    const systemContent = await buildUnifiedBriefChatSystemPrompt(run, brief);
    const history: LLMMessage[] = messages
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

    const chatMessages: LLMMessage[] = [
      { role: "system", content: systemContent },
      ...history,
      { role: "user", content: newMessage },
    ];

    const client = getClient("anthropic");
    const response = await client.run(chatMessages, {
      temperature: 0.45,
      maxTokens: 3072,
    });

    const assistantContent = (response.content ?? "").trim() || "I did not get a response—try again in a moment.";

    const prior = run.unified_brief_chat_messages ?? [];
    const updatedMessages = [...prior, { role: "user" as const, content: newMessage }, { role: "assistant" as const, content: assistantContent }];

    const updated: DecisionRunResult = {
      ...run,
      unified_brief_chat_messages: updatedMessages,
    };
    await replaceRun(run_id, updated);

    return NextResponse.json({
      content: assistantContent,
      unified_brief_chat_messages: updatedMessages,
    });
  } catch (error) {
    console.error("[unified-brief-chat]", error);
    const message = error instanceof Error ? error.message : "";
    if (message.includes("API_KEY") && message.includes("not set")) {
      return NextResponse.json(
        {
          error:
            "Anthropic is not configured. Add ANTHROPIC_API_KEY to your .env to chat about the unified brief.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: message || "Chat failed" }, { status: 500 });
  }
}
