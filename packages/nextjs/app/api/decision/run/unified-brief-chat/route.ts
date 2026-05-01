import { NextRequest, NextResponse } from "next/server";
import { getRun, getRunsByDecisionId, replaceRun } from "@/lib/db/runs";
import { canonicalRunsForUnifiedBriefDecision } from "@/lib/best-of-worlds-incomplete";
import { runHasAnalysisForUnifiedBrief } from "@/lib/unified-brief-eligibility";
import { buildBestOfWorldsSourceUserContent } from "@/lenses/brief";
import { getClient } from "@/llm";
import type { LLMMessage } from "@/llm/types";
import type { DecisionBrief, DecisionRunResult, LLMProviderName } from "@/types/decision";
import {
  UNIFIED_BRIEF_CHAT_RESPONSE_SCHEMA,
  applyUnifiedBriefStructuredToBrief,
  parseUnifiedBriefChatStructured,
} from "@/lib/unified-brief-chat-structured";
import { stripSuggestFormatTags } from "@/lib/suggest-format-tag";

export const maxDuration = 60;

/** Leave headroom for brief + instructions + chat history inside model context. */
const MAX_SOURCE_CHARS = 92_000;

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Merge client-supplied Unified Brief (unsaved edits) onto the stored brief for chat context only. */
function briefForChatFromOverride(raw: unknown, stored: DecisionBrief): DecisionBrief {
  if (!raw || typeof raw !== "object") return stored;
  const o = raw as Partial<DecisionBrief>;
  const sections = o.custom_sections;
  const customOk =
    Array.isArray(sections) &&
    sections.every(
      (s) =>
        s &&
        typeof s === "object" &&
        typeof (s as { heading?: string }).heading === "string" &&
        typeof (s as { content?: string }).content === "string"
    );
  return {
    title: typeof o.title === "string" ? o.title : stored.title,
    generated_at: typeof o.generated_at === "string" ? o.generated_at : stored.generated_at,
    summary: typeof o.summary === "string" ? o.summary : stored.summary,
    recommendation: typeof o.recommendation === "string" ? o.recommendation : stored.recommendation,
    key_considerations: Array.isArray(o.key_considerations)
      ? (o.key_considerations as unknown[]).filter((x): x is string => typeof x === "string")
      : stored.key_considerations,
    next_steps: Array.isArray(o.next_steps)
      ? (o.next_steps as unknown[]).filter((x): x is string => typeof x === "string")
      : stored.next_steps,
    custom_sections: customOk ? (sections as DecisionBrief["custom_sections"]) : stored.custom_sections,
  };
}

function formatUnifiedBriefForPrompt(b: DecisionBrief): string {
  const lines: string[] = [];
  lines.push(`# ${b.title || "Unified Brief"}`);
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

const UNIFIED_BRIEF_CHAT_PROVIDERS: LLMProviderName[] = ["anthropic", "openai", "gemini"];

function isUnifiedBriefChatProvider(s: string): s is LLMProviderName {
  return UNIFIED_BRIEF_CHAT_PROVIDERS.includes(s as LLMProviderName);
}

function priorMessagesForProvider(run: DecisionRunResult, provider: LLMProviderName) {
  const by = run.unified_brief_chat_by_provider?.[provider];
  if (by && by.length > 0) return by;
  if (provider === "anthropic" && run.unified_brief_chat_messages?.length) {
    return run.unified_brief_chat_messages;
  }
  return [];
}

async function buildUnifiedBriefChatSystemPrompt(
  storageRun: DecisionRunResult,
  brief: DecisionBrief,
  chatProvider: LLMProviderName
): Promise<string> {
  const allRuns = await getRunsByDecisionId(storageRun.decision_id);
  const canonical = canonicalRunsForUnifiedBriefDecision(allRuns);
  const eligible = canonical.filter(runHasAnalysisForUnifiedBrief);

  let source =
    eligible.length > 0
      ? buildBestOfWorldsSourceUserContent(storageRun, eligible)
      : "(No runs with analysis were found for this decision; raw merge inputs are unavailable.)";

  if (source.length > MAX_SOURCE_CHARS) {
    source =
      source.slice(0, MAX_SOURCE_CHARS - 220).replace(/\s+\S*$/, "") +
      "\n\n[…Source material truncated for chat context limits—earlier sections are preserved. Ask a narrower question (e.g. one provider run) if you need a specific quote.…]\n";
  }

  const briefBlock = formatUnifiedBriefForPrompt(brief);

  const sharedLayers = `You have two layers of context:

1. **Unified Brief** — the executive synthesis. This is the primary “what we recommend” view.
2. **Raw synthesis inputs** — the **same merged payload** used to generate that brief: decision intake/clarifications (from the storage run), each **Run: {Provider} · {Posture}** block with lens extracts and that run’s brief excerpts, plus merged research and variants. When the user asks what **Gemini**, **OpenAI**, or **Anthropic** contributed specifically, or wants wording / framing from a given model, **quote or paraphrase from the matching run block** and name the provider · posture from the heading. If something only appears in a run block and not in the Unified Brief, say so explicitly.

Rules:
- Prefer the **raw run blocks** for provider-specific nuance; use the **Unified Brief** for the consolidated recommendation unless the question is about synthesis choices or omissions.
- If source material was truncated (note in the raw section), say so honestly.
- Do not browse the web or use tools. Markdown is fine.

## Structured reply (required)

Your response must follow the enforced JSON schema. Put your user-facing answer in **message** (GitHub-flavored markdown).

**In-place vs big additions:** Small changes (**bullets**, **next steps**, **summary/recommendation/title** wording, **custom_sections** tweaks) always use **replace**/**append** below — they update the Unified Brief **in place**. Reserve **message** for proposing **large new appendices** only in prose (e.g. “we could add a full RACI section”) without implying a separate product button unless the user is explicitly exploring a **major new section**; routine edits must use JSON persist fields.

**Persisting edits** — when the user asks to add, remove, **rewrite / rephrase / fix one bullet**, or replace parts of the **stored** Unified Brief, you **must** set the matching structured actions so the app saves the change. Describing the rewrite only in **message** without **replace**/**append** leaves the brief unchanged.

- **Rewrite one bullet:** **key_considerations_action** or **next_steps_action** = **replace** with **values** = the **complete** new list (copy every other item verbatim from the brief; change only the line they asked about).
- **next_steps_action** / **key_considerations_action**: **none** only if they did not ask to change those lists (use **[]**). **append** = add strings. **replace** = full new list.
- **summary_action**, **recommendation_action**, **title_action**: **replace** with full **\*_text** when they asked to change that field.
- **custom_sections_action**: **none** + **[]** unless they asked to replace appendix sections.

When they want discussion only with **no** brief change, use **none** for every action.

## Unified Brief

${briefBlock}

---

## Raw inputs used to create the Unified Brief (same construction as synthesis)

${source}`;

  if (chatProvider === "anthropic") {
    return `You are Claude (Anthropic). The user is discussing their **Unified Brief** (first section below) that was produced by merging every eligible provider/posture run, research, and variants on this decision, then synthesized with Anthropic’s model as the Unified Brief author.

${sharedLayers}`;
  }

  const youAre =
    chatProvider === "openai"
      ? "You are ChatGPT (OpenAI)."
      : "You are Gemini (Google).";

  return `${youAre} The user is discussing a **Unified Brief** shown below.

**Authorship (critical):** That Unified Brief text was **written / synthesized by Anthropic’s Claude**, not by you. This product merged every eligible provider/posture run, research, and variants, then had **Anthropic’s model** produce the structured Unified Brief. You are a **separate** assistant helping them discuss, critique, and clarify that artifact and the raw inputs. **Do not** claim you wrote the Unified Brief, chose its recommendations, or speak as if you were the synthesizer. If asked who authored the Unified Brief, say clearly that **Anthropic’s model** produced it and you are reviewing it.

${sharedLayers}`;
}

function providerConfigError(provider: LLMProviderName): { status: number; body: string } {
  const env =
    provider === "anthropic"
      ? "ANTHROPIC_API_KEY"
      : provider === "openai"
        ? "OPENAI_API_KEY"
        : "GEMINI_API_KEY";
  const label = provider === "anthropic" ? "Anthropic" : provider === "openai" ? "OpenAI" : "Google Gemini";
  return {
    status: 503,
    body: `${label} is not configured. Add ${env} to your .env to chat about the Unified Brief with this model.`,
  };
}

/**
 * POST /api/decision/run/unified-brief-chat
 * Body: { run_id, llm_provider?, messages?, newMessage, unified_brief_override?: DecisionBrief }
 * Optional `unified_brief_override` is merged onto the stored Unified Brief for this turn’s context. If the model
 * returns structured persist actions, **decision_brief_best_of_worlds** may be updated and saved on this run.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let activeChatProvider: LLMProviderName = "anthropic";
  try {
    const body = (await request.json()) as {
      run_id?: string;
      llm_provider?: string;
      messages?: { role: "user" | "assistant"; content: string }[];
      newMessage?: string;
      unified_brief_override?: unknown;
    };

    const run_id = typeof body.run_id === "string" ? body.run_id.trim() : "";
    const rawProvider = typeof body.llm_provider === "string" ? body.llm_provider.trim().toLowerCase() : "";
    const llm_provider: LLMProviderName = isUnifiedBriefChatProvider(rawProvider) ? rawProvider : "anthropic";
    activeChatProvider = llm_provider;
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

    const storedBrief = run.decision_brief_best_of_worlds;
    if (!storedBrief) {
      return NextResponse.json(
        { error: "Generate a Unified Brief on this page before starting chat." },
        { status: 400 }
      );
    }

    const brief = briefForChatFromOverride(body.unified_brief_override, storedBrief);

    const systemContent = await buildUnifiedBriefChatSystemPrompt(run, brief, llm_provider);
    const priorFromDb = priorMessagesForProvider(run, llm_provider);
    const historyFromClient: LLMMessage[] = messages
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

    const history =
      historyFromClient.length > 0
        ? historyFromClient
        : priorFromDb.map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

    const chatMessages: LLMMessage[] = [
      { role: "system", content: systemContent },
      ...history,
      { role: "user", content: newMessage },
    ];

    const client = getClient(llm_provider);
    const response = await client.run(chatMessages, {
      schema: UNIFIED_BRIEF_CHAT_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      temperature: 0.45,
      maxTokens: 8192,
    });

    let assistantContent = "";
    let briefUpdated = false;
    let briefSnapshotBefore: DecisionBrief | undefined;
    let decisionBriefBest = run.decision_brief_best_of_worlds as DecisionBrief;

    briefSnapshotBefore = JSON.parse(JSON.stringify(brief)) as DecisionBrief;

    const parsedCandidate =
      response.parsed ??
      (() => {
        try {
          const t = (response.content ?? "").trim();
          if (t.startsWith("{")) return JSON.parse(t) as unknown;
        } catch {
          /* ignore */
        }
        return undefined;
      })();

    const structured = parseUnifiedBriefChatStructured(parsedCandidate);
    if (structured) {
      assistantContent =
        structured.message.trim() || "I did not get a response—try again in a moment.";
      const { nextBrief, changed } = applyUnifiedBriefStructuredToBrief(brief, structured);
      if (changed) {
        decisionBriefBest = nextBrief;
        briefUpdated = true;
      }
    } else {
      let raw = (response.content ?? "").trim();
      assistantContent = raw || "I did not get a response—try again in a moment.";
      if (raw.startsWith("{")) {
        try {
          const o = JSON.parse(raw) as Record<string, unknown>;
          if (typeof o.message === "string" && o.message.trim()) {
            assistantContent = o.message.trim();
          }
        } catch {
          /* keep raw */
        }
      }
    }

    if (briefUpdated && assistantContent) {
      assistantContent = stripSuggestFormatTags(assistantContent);
    }

    const prior = priorFromDb;
    const updatedMessages = [...prior, { role: "user" as const, content: newMessage }, { role: "assistant" as const, content: assistantContent }];

    const mergedBase: NonNullable<DecisionRunResult["unified_brief_chat_by_provider"]> = {
      ...(run.unified_brief_chat_by_provider ?? {}),
    };
    if (!mergedBase.anthropic?.length && run.unified_brief_chat_messages?.length) {
      mergedBase.anthropic = run.unified_brief_chat_messages;
    }

    const nextByProvider: DecisionRunResult["unified_brief_chat_by_provider"] = {
      ...mergedBase,
      [llm_provider]: updatedMessages,
    };

    const updated: DecisionRunResult = {
      ...run,
      decision_brief_best_of_worlds: decisionBriefBest,
      unified_brief_chat_by_provider: nextByProvider,
      ...(llm_provider === "anthropic" ? { unified_brief_chat_messages: updatedMessages } : {}),
    };
    await replaceRun(run_id, updated);

    return NextResponse.json({
      content: assistantContent,
      llm_provider,
      brief_updated: briefUpdated,
      ...(briefUpdated && briefSnapshotBefore ? { brief_snapshot_before: briefSnapshotBefore } : {}),
      ...(briefUpdated ? { decision_brief_best_of_worlds: decisionBriefBest } : {}),
      unified_brief_chat_by_provider: nextByProvider,
      unified_brief_chat_messages: nextByProvider.anthropic ?? run.unified_brief_chat_messages,
    });
  } catch (error) {
    console.error("[unified-brief-chat]", error);
    const errObj = error as { message?: string; provider?: string };
    const message =
      error instanceof Error ? error.message : typeof errObj.message === "string" ? errObj.message : "";
    if (message.includes("API_KEY") && message.includes("not set")) {
      const provider = errObj.provider;
      const p =
        provider === "openai" || provider === "gemini" || provider === "anthropic"
          ? (provider as LLMProviderName)
          : activeChatProvider;
      const { status, body } = providerConfigError(p);
      return NextResponse.json({ error: body }, { status });
    }
    return NextResponse.json({ error: message || "Chat failed" }, { status: 500 });
  }
}
