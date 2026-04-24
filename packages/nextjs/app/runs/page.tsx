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

type RunWithMeta = DecisionRunResult & { createdAt?: Date | string };

interface DecisionGroup {
  decision_id: string;
  title: string;
  situation: string;
  latestAt: Date;
  runs: RunWithMeta[];
}

function groupByDecision(runs: RunWithMeta[]): DecisionGroup[] {
  const map = new Map<string, DecisionGroup>();

  for (const run of runs) {
    const id = run.decision_id;
    if (!map.has(id)) {
      map.set(id, {
        decision_id: id,
        title: run.decision_title || "",
        situation: run.intake?.situation || "",
        latestAt: run.createdAt ? new Date(run.createdAt) : new Date(0),
        runs: [],
      });
    }
    const group = map.get(id)!;
    // Use whichever run has a decision_title
    if (!group.title && run.decision_title) group.title = run.decision_title;
    const runDate = run.createdAt ? new Date(run.createdAt) : new Date(0);
    if (runDate > group.latestAt) group.latestAt = runDate;
    group.runs.push(run);
  }

  // Sort runs within each group newest first
  for (const group of map.values()) {
    group.runs.sort((a, b) => {
      const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return db - da;
    });
  }

  // Sort groups newest first
  return Array.from(map.values()).sort((a, b) => b.latestAt.getTime() - a.latestAt.getTime());
}

async function getUserRuns(userId: string, isAdmin: boolean): Promise<RunWithMeta[]> {
  try {
    const client = await clientPromise;
    const db = client.db(process.env.DB_NAME || "decision-copilot");
    const query = isAdmin ? {} : { user_id: userId };
    const docs = await db
      .collection("runs")
      .find(query)
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();
    return docs as unknown as RunWithMeta[];
  } catch (err) {
    console.error("[runs page] Error fetching runs:", err);
    return [];
  }
}

export default async function RunsDashboard({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/auth/signin?callbackUrl=/runs");
  }

  const { new: newDecisionId } = await searchParams;
  const isAdmin = (session.user as { is_admin?: boolean }).is_admin ?? false;
  const runs = await getUserRuns(session.user.id, isAdmin);
  const groups = groupByDecision(runs);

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
          <p className="mt-1.5 text-sm text-zinc-500">
            {groups.length === 0
              ? "No decisions yet"
              : `${groups.length} decision${groups.length === 1 ? "" : "s"}, ${runs.length} run${runs.length === 1 ? "" : "s"}`}
          </p>
        </div>
      </div>

      {/* Groups */}
      <div className="mx-auto max-w-4xl px-6 py-8">
        {groups.length === 0 ? (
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
          <div className="space-y-4">
            {groups.map((group) => {
              const isNew = newDecisionId === group.decision_id;
              const headline = group.title || group.situation.slice(0, 80) || "Untitled decision";
              const snippet = group.title && group.situation
                ? group.situation.slice(0, 140) + (group.situation.length > 140 ? "…" : "")
                : null;
              const groupDate = group.latestAt.getTime() > 0
                ? group.latestAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                : null;

              return (
                <div
                  key={group.decision_id}
                  className={`rounded-xl border bg-white shadow-sm overflow-hidden ${isNew ? "border-indigo-400 ring-2 ring-indigo-200" : "border-zinc-200"}`}
                >
                  {/* Decision header */}
                  <div className={`px-5 pt-5 pb-4 border-b ${isNew ? "border-indigo-100 bg-indigo-50/40" : "border-zinc-100"}`}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                          {isNew && (
                            <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">
                              New
                            </span>
                          )}
                          <p className="text-sm font-semibold text-zinc-900 leading-snug">
                            {headline}
                          </p>
                        </div>
                        {snippet && (
                          <p className="mt-1 text-xs text-zinc-500 leading-relaxed line-clamp-2">
                            {snippet}
                          </p>
                        )}
                      </div>
                      {groupDate && (
                        <time className="shrink-0 text-xs text-zinc-400 mt-0.5">{groupDate}</time>
                      )}
                    </div>
                  </div>

                  {/* Runs within this decision */}
                  <div className="divide-y divide-zinc-100">
                    {group.runs.map((run) => {
                      const runDate = run.createdAt
                        ? new Date(run.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                        : null;
                      return (
                        <Link
                          key={run.run_id}
                          href={`/run/chat?run_id=${run.run_id}`}
                          className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-zinc-50 transition-colors group"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {run.intake?.posture && <PostureBadge posture={run.intake.posture} />}
                            {run.llm_provider && <ProviderBadge provider={run.llm_provider} />}
                            <StatusBadge status={run.status} />
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            {runDate && <time className="text-xs text-zinc-400">{runDate}</time>}
                            <svg
                              width="14" height="14" viewBox="0 0 24 24" fill="none"
                              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                              className="text-zinc-300 group-hover:text-zinc-500 transition-colors"
                            >
                              <path d="M9 18l6-6-6-6"/>
                            </svg>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
