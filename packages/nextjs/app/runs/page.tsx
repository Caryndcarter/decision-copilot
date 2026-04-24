import "server-only";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { clientPromise } from "@/server/config/database";
import { SessionNav } from "@/app/components/session-nav";
import type { DecisionRunResult } from "@/types/decision";

const POSTURE_LABELS: Record<string, string> = {
  explore: "Explore",
  pressure_test: "Pressure test",
  surface_risks: "Surface risks",
  generate_alternatives: "Generate alternatives",
};

const PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
};

function PostureBadge({ posture }: { posture: string }) {
  const colors: Record<string, string> = {
    explore: "bg-blue-50 text-blue-700",
    pressure_test: "bg-amber-50 text-amber-700",
    surface_risks: "bg-red-50 text-red-700",
    generate_alternatives: "bg-violet-50 text-violet-700",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[posture] ?? "bg-zinc-100 text-zinc-600"}`}>
      {POSTURE_LABELS[posture] ?? posture}
    </span>
  );
}

function ProviderBadge({ provider }: { provider: string }) {
  const colors: Record<string, string> = {
    openai: "bg-emerald-50 text-emerald-700",
    anthropic: "bg-orange-50 text-orange-700",
    gemini: "bg-blue-50 text-blue-700",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[provider] ?? "bg-zinc-100 text-zinc-600"}`}>
      {PROVIDER_LABELS[provider] ?? provider}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    complete: { label: "Complete", cls: "bg-emerald-50 text-emerald-700" },
    pending_brief: { label: "Pending brief", cls: "bg-amber-50 text-amber-700" },
    awaiting_clarification: { label: "Awaiting answers", cls: "bg-amber-50 text-amber-700" },
    processing_clarification: { label: "Processing", cls: "bg-indigo-50 text-indigo-700" },
  };
  const { label, cls } = map[status] ?? { label: status, cls: "bg-zinc-100 text-zinc-600" };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>
      {label}
    </span>
  );
}

async function getUserRuns(userId: string, isAdmin: boolean): Promise<DecisionRunResult[]> {
  try {
    const client = await clientPromise;
    const db = client.db(process.env.DB_NAME || "decision-copilot");
    const query = isAdmin ? {} : { user_id: userId };
    const docs = await db
      .collection("runs")
      .find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return docs as unknown as DecisionRunResult[];
  } catch (err) {
    console.error("[runs page] Error fetching runs:", err);
    return [];
  }
}

export default async function RunsDashboard() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/auth/signin?callbackUrl=/runs");
  }

  const isAdmin = (session.user as { is_admin?: boolean }).is_admin ?? false;
  const runs = await getUserRuns(session.user.id, isAdmin);

  return (
    <main className="min-h-screen bg-zinc-50">
      {/* Nav */}
      <nav className="sticky top-0 z-50 border-b border-white/10 bg-zinc-950/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-500 flex items-center justify-center">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
              </svg>
            </div>
            <span className="text-white font-semibold tracking-tight">Decision Copilot</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/intake"
              className="inline-flex items-center rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              New decision
            </Link>
            <SessionNav />
          </div>
        </div>
      </nav>

      {/* Page header */}
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-4xl px-6 py-8">
          <h1 className="text-2xl font-bold text-zinc-900 tracking-tight">My decisions</h1>
          <p className="mt-1.5 text-sm text-zinc-500">Your decision analyses and briefs</p>
        </div>
      </div>

      {/* Runs list */}
      <div className="mx-auto max-w-4xl px-6 py-8">
        {runs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-12 text-center">
            <p className="text-zinc-500 text-sm">No decisions yet.</p>
            <Link
              href="/intake"
              className="mt-4 inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              Start your first →
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {runs.map((run) => {
              const headline =
                run.decision_title ||
                run.intake?.situation?.slice(0, 80) ||
                "Untitled decision";
              const runWithMeta = run as unknown as { createdAt?: Date | string };
              const date = runWithMeta.createdAt
                ? new Date(runWithMeta.createdAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : null;

              return (
                <Link
                  key={run.run_id}
                  href={`/run/chat?run_id=${run.run_id}`}
                  className="block rounded-xl border border-zinc-200 bg-white p-5 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-zinc-900 leading-snug truncate">
                        {headline}
                      </p>
                      {run.intake?.situation && run.decision_title && (
                        <p className="mt-1 text-xs text-zinc-500 leading-relaxed line-clamp-2">
                          {run.intake.situation.slice(0, 120)}
                          {run.intake.situation.length > 120 ? "…" : ""}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {run.intake?.posture && <PostureBadge posture={run.intake.posture} />}
                        {run.llm_provider && <ProviderBadge provider={run.llm_provider} />}
                        <StatusBadge status={run.status} />
                      </div>
                    </div>
                    {date && (
                      <time className="shrink-0 text-xs text-zinc-400 mt-0.5">{date}</time>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
