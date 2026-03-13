import { NextRequest, NextResponse } from "next/server";
import { getRun, replaceRun } from "@/lib/db/runs";
import { runRiskLens, runReversibilityLens, runPeopleLens } from "@/lenses";
import { runBriefSynthesis } from "@/lenses/brief";
import type { DecisionRunResult, RunVariant, LensOutput, DecisionBrief, LLMProviderName } from "@/types/decision";
import { v4 as uuid } from "uuid";

/**
 * Run all lenses in parallel for variant creation
 */
async function runLensesForVariant(
  run: DecisionRunResult,
  provider: LLMProviderName
): Promise<LensOutput[]> {
  const [risk, reversibility, people] = await Promise.all([
    runRiskLens(run.intake, run.clarifications, provider),
    runReversibilityLens(run.intake, run.clarifications, provider),
    runPeopleLens(run.intake, run.clarifications, provider),
  ]);
  return [risk, reversibility, people];
}

/**
 * Generate a user-friendly label from the format instruction
 */
function generateVariantLabel(formatInstruction: string): string {
  // Try to extract key concept from instruction
  const instruction = formatInstruction.toLowerCase();

  if (instruction.includes("timeline")) return "With Timeline";
  if (instruction.includes("cost")) return "With Cost Breakdown";
  if (instruction.includes("stakeholder") && instruction.includes("communication")) return "With Communication Plan";
  if (instruction.includes("risk") && instruction.includes("mitigation")) return "With Risk Playbook";
  if (instruction.includes("metric") || instruction.includes("success")) return "With Success Metrics";
  if (instruction.includes("contingenc")) return "With Contingency Plans";
  if (instruction.includes("comparison") || instruction.includes("matrix")) return "With Comparison Matrix";

  // Fallback: truncate instruction
  const truncated = formatInstruction.slice(0, 30);
  return truncated.length < formatInstruction.length ? `${truncated}...` : truncated;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = await request.json();
    const { run_id, format_instruction } = body as {
      run_id?: string;
      format_instruction?: string;
    };

    if (!run_id?.trim()) {
      return NextResponse.json({ error: "run_id is required" }, { status: 400 });
    }
    if (!format_instruction?.trim()) {
      return NextResponse.json({ error: "format_instruction is required" }, { status: 400 });
    }

    const run = await getRun(run_id.trim());
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    if (run.status !== "complete") {
      return NextResponse.json(
        { error: "Can only create variants for complete runs" },
        { status: 400 }
      );
    }

    const provider = run.llm_provider ?? "openai";

    // Re-run lenses (they may produce slightly different output, which is fine)
    const lensOutputs = await runLensesForVariant(run, provider);

    // Run brief synthesis with format instruction
    console.log("[Variant] Creating variant with format instruction:", format_instruction.trim());
    const brief = await runBriefSynthesis(
      run.intake,
      lensOutputs,
      run.clarifications,
      provider,
      format_instruction.trim()
    );
    console.log("[Variant] Brief custom_sections:", brief.custom_sections);

    // Create the variant
    const variant: RunVariant = {
      variant_id: uuid(),
      label: generateVariantLabel(format_instruction.trim()),
      format_instruction: format_instruction.trim(),
      lens_outputs: lensOutputs,
      decision_brief: brief,
      created_at: new Date().toISOString(),
    };

    // Add to run's variants array
    const updatedRun: DecisionRunResult = {
      ...run,
      variants: [...(run.variants ?? []), variant],
    };

    await replaceRun(run_id.trim(), updatedRun);

    return NextResponse.json({
      success: true,
      variant_id: variant.variant_id,
      run: updatedRun
    });

  } catch (error) {
    console.error("Variant creation error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
