import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { anthropic } from "@/llm/anthropic";
import type { DecisionIntake } from "@/types/decision";

export const maxDuration = 60;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface FreeformChatRequest {
  messages: ChatMessage[];
  newMessage: string;
  output: Record<string, unknown>;
  intake: DecisionIntake;
}

function buildSystemPrompt(intake: DecisionIntake, output: Record<string, unknown>): string {
  const postureNote =
    intake.posture === "pressure_test" && intake.leaning_direction
      ? `\nLeaning toward: ${intake.leaning_direction}`
      : "";

  return `You are an expert decision analyst. The user has already received a structured analysis of their decision and wants to discuss it with you.

## Decision context
Situation: ${intake.situation}
Constraints: ${intake.constraints}${intake.knowns_assumptions ? `\nWhat they know/assume: ${intake.knowns_assumptions}` : ""}${intake.unknowns ? `\nWhat they don't know: ${intake.unknowns}` : ""}${postureNote}
Analysis posture: ${intake.posture.replace(/_/g, " ")}

## Your analysis
${JSON.stringify(output, null, 2)}

Answer questions about this analysis, help the user think through implications, challenge assumptions, or explore angles not covered above. Be direct and specific — reference the analysis content when relevant.`;
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as FreeformChatRequest;
    const { messages, newMessage, output, intake } = body;

    if (!newMessage?.trim()) {
      return NextResponse.json({ error: "newMessage is required" }, { status: 400 });
    }
    if (!output || typeof output !== "object") {
      return NextResponse.json({ error: "output is required" }, { status: 400 });
    }
    if (!intake?.situation) {
      return NextResponse.json({ error: "intake is required" }, { status: 400 });
    }

    const systemPrompt = buildSystemPrompt(intake, output);

    const history = (messages ?? []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const response = await anthropic.run(
      [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: newMessage.trim() },
      ],
      { temperature: 0.7, maxTokens: 2048 }
    );

    return NextResponse.json({ content: response.content });
  } catch (error) {
    console.error("[freeform/chat]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
