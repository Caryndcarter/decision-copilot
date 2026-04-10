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

  // Fallback: short tab label (full instruction stays on variant.format_instruction)
  const t = formatInstruction.trim();
  const maxLen = 72;
  if (t.length <= maxLen) return t;
  const cut = t.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > maxLen * 0.45 ? cut.slice(0, lastSpace) : cut;
  return `${base}…`;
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

    if (run.status !== "complete" && run.status !== "pending_brief") {
      const clarification =
        run.status === "awaiting_clarification" || run.status === "processing_clarification";
      return NextResponse.json(
        {
          error: clarification
            ? "Finish clarification first; brief variants are available once this run is complete or the brief is ready."
            : "Can only create variants when the run is complete or the brief is pending (not during earlier steps).",
        },
        { status: 400 }
      );
    }

    const provider = run.llm_provider ?? "openai";

    // Re-run lenses (they may produce slightly different output, which is fine)
    const lensOutputs = await runLensesForVariant(run, provider);

    // Run brief synthesis with format instruction
    const formatInstructionTrimmed = format_instruction.trim();
    console.log("[Variant] Creating variant with format instruction:", formatInstructionTrimmed);
    let brief = await runBriefSynthesis(
      run.intake,
      lensOutputs,
      run.clarifications,
      provider,
      formatInstructionTrimmed
    );
    console.log("[Variant] Brief custom_sections:", brief.custom_sections);

    // User asked for one thing—keep only one section so we don't show an unwanted timeline etc.
    if (brief.custom_sections && brief.custom_sections.length > 1) {
      brief = { ...brief, custom_sections: [brief.custom_sections[0]] };
    }

    // Ensure at least one custom section so the variant tab never appears empty
    if (!brief.custom_sections?.length) {
      brief = {
        ...brief,
        custom_sections: [
          {
            heading: formatInstructionTrimmed.length > 60 ? formatInstructionTrimmed.slice(0, 60) + "…" : formatInstructionTrimmed,
            content: "This section is based on your request. The content could not be generated automatically—consider editing the brief to add the details.",
          },
        ],
      };
    }

    // Create the variant (explicit copy so custom_sections serializes reliably)
    const variant: RunVariant = {
      variant_id: uuid(),
      label: generateVariantLabel(format_instruction.trim()),
      format_instruction: format_instruction.trim(),
      lens_outputs: lensOutputs,
      decision_brief: {
        ...brief,
        custom_sections: [...(brief.custom_sections ?? [])],
      },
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
