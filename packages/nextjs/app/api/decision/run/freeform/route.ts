import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/auth";
import type { DecisionIntake, Posture } from "@/types/decision";
import { runFreeformAnalysis } from "@/lenses/freeform";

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
    const result = await runFreeformAnalysis(intake);
    return NextResponse.json(result);
  } catch (error) {
    console.error("[freeform]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
