import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/auth";
import type { DecisionIntake, DecisionRunResult, Posture } from "@/types/decision";
import { runFreeformAnalysis } from "@/lenses/freeform";
import { insertRun } from "@/lib/db/runs";

export const maxDuration = 60;

function isValidPosture(p: string): p is Posture {
  return ["explore", "pressure_test", "surface_risks", "generate_alternatives"].includes(p);
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as { intake: Omit<DecisionIntake, "decision_id"> };
    const raw = body.intake;

    if (!raw?.situation?.trim()) {
      return NextResponse.json({ error: "situation is required" }, { status: 400 });
    }
    if (!raw?.constraints?.trim()) {
      return NextResponse.json({ error: "constraints is required" }, { status: 400 });
    }
    if (!raw?.posture || !isValidPosture(raw.posture)) {
      return NextResponse.json({ error: "valid posture is required" }, { status: 400 });
    }

    const intake: DecisionIntake = { ...raw, decision_id: randomUUID() } as DecisionIntake;
    const freeformResult = await runFreeformAnalysis(intake);

    const run: DecisionRunResult = {
      decision_id: intake.decision_id,
      run_id: randomUUID(),
      status: "complete",
      intake,
      clarification_questions: [],
      clarification_needed: false,
      clarifications: [],
      lens_outputs: [],
      llm_provider: "anthropic",
      freeform_output: freeformResult.output,
      user_id: session.user.id,
    };

    await insertRun(run);

    return NextResponse.json({
      run_id: run.run_id,
      decision_id: run.decision_id,
      model: freeformResult.model,
      generated_at: freeformResult.generated_at,
      output: freeformResult.output,
      intake,
    });
  } catch (error) {
    console.error("[freeform]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
