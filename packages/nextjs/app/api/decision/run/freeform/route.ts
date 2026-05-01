import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/auth";
import type { DecisionIntake, DecisionRunResult, LLMProviderName } from "@/types/decision";
import { runFreeformAnalysis } from "@/lenses/freeform";
import { insertRun } from "@/lib/db/runs";

export const maxDuration = 60;

function isValidPosture(p: string): p is DecisionIntake["posture"] {
  return ["explore", "pressure_test", "surface_risks", "generate_alternatives"].includes(p);
}

function isSingleProvider(p: string): p is LLMProviderName {
  return p === "openai" || p === "anthropic" || p === "gemini";
}

function buildFreeformRunRecord(params: {
  intake: DecisionIntake;
  user_id: string;
  provider: LLMProviderName;
  freeform: Awaited<ReturnType<typeof runFreeformAnalysis>>;
}): DecisionRunResult {
  const { intake, user_id, provider, freeform } = params;
  return {
    decision_id: intake.decision_id,
    run_id: randomUUID(),
    status: "complete",
    intake,
    clarification_questions: [],
    clarification_needed: false,
    clarifications: [],
    lens_outputs: [],
    llm_provider: provider,
    freeform_output: freeform.output,
    freeform_model: freeform.model,
    freeform_generated_at: freeform.generated_at,
    user_id,
  };
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as {
      intake: Omit<DecisionIntake, "decision_id">;
      llm_provider?: LLMProviderName | "all";
    };
    const raw = body.intake;
    const requested = body.llm_provider ?? "anthropic";

    if (!raw?.situation?.trim()) {
      return NextResponse.json({ error: "situation is required" }, { status: 400 });
    }
    if (!raw?.constraints?.trim()) {
      return NextResponse.json({ error: "constraints is required" }, { status: 400 });
    }
    if (!raw?.posture || !isValidPosture(raw.posture)) {
      return NextResponse.json({ error: "valid posture is required" }, { status: 400 });
    }
    if (raw.posture === "pressure_test" && !raw.leaning_direction?.trim()) {
      return NextResponse.json({ error: "leaning_direction is required when posture is pressure_test" }, { status: 400 });
    }

    const decision_id = randomUUID();
    const intake: DecisionIntake = { ...raw, decision_id } as DecisionIntake;
    const user_id = session.user.id;

    if (requested === "all") {
      const providers: LLMProviderName[] = ["openai", "anthropic", "gemini"];
      const runs: DecisionRunResult[] = [];
      for (const provider of providers) {
        const freeformResult = await runFreeformAnalysis(intake, provider);
        const run = buildFreeformRunRecord({ intake, user_id, provider, freeform: freeformResult });
        await insertRun(run);
        runs.push(run);
      }
      return NextResponse.json({
        runs,
        primary_run_id: runs[0]!.run_id,
        decision_id: intake.decision_id,
      });
    }

    if (!isSingleProvider(requested)) {
      return NextResponse.json({ error: "llm_provider must be openai, anthropic, gemini, or all" }, { status: 400 });
    }

    const freeformResult = await runFreeformAnalysis(intake, requested);
    const run = buildFreeformRunRecord({ intake, user_id, provider: requested, freeform: freeformResult });
    await insertRun(run);

    return NextResponse.json({
      run_id: run.run_id,
      decision_id: run.decision_id,
      model: freeformResult.model,
      generated_at: freeformResult.generated_at,
      output: freeformResult.output,
      intake,
      llm_provider: requested,
    });
  } catch (error) {
    console.error("[freeform]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
