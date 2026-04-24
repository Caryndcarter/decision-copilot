import { NextRequest, NextResponse } from "next/server";
import { getRun, getRunsByDecisionId, replaceRun } from "@/lib/db/runs";
import { runBestOfWorldsBriefSynthesis } from "@/lenses/brief";
import {
  canonicalRunsForUnifiedBriefDecision,
  listIncompleteRunsForBestOfWorlds,
} from "@/lib/best-of-worlds-incomplete";
import { runHasAnalysisForUnifiedBrief } from "@/lib/unified-brief-eligibility";
import type { DecisionRunResult } from "@/types/decision";

export const maxDuration = 60;

/**
 * POST /api/decision/run/best-of-worlds-brief
 * Body: { run_id: string } — anchor run; loads all runs for same decision_id.
 * Uses Anthropic only. Persists `decision_brief_best_of_worlds` on the anchor run.
 * Response includes `incomplete_runs` for UI warnings (runs not complete / pending_brief).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { run_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const run_id = typeof body.run_id === "string" ? body.run_id.trim() : "";
  if (!run_id) {
    return NextResponse.json({ error: "run_id is required" }, { status: 400 });
  }

  const anchor = await getRun(run_id);
  if (!anchor) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const allRuns = await getRunsByDecisionId(anchor.decision_id);
  const canonicalRuns = canonicalRunsForUnifiedBriefDecision(allRuns, { preferRunId: anchor.run_id });
  const eligible = canonicalRuns.filter(runHasAnalysisForUnifiedBrief);
  if (eligible.length === 0) {
    return NextResponse.json(
      { error: "No runs with analysis found for this decision yet." },
      { status: 400 }
    );
  }

  const incomplete_runs = listIncompleteRunsForBestOfWorlds(allRuns, anchor.run_id);

  try {
    const decision_brief_best_of_worlds = await runBestOfWorldsBriefSynthesis(anchor, eligible);
    const updated: DecisionRunResult = {
      ...anchor,
      decision_brief_best_of_worlds,
    };
    await replaceRun(run_id, updated);
    return NextResponse.json({ run: updated, incomplete_runs });
  } catch (err) {
    console.error("[best-of-worlds-brief]", err);
    const message = err instanceof Error ? err.message : "Brief synthesis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
