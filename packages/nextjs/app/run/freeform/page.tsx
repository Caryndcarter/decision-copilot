"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { FreeformResult } from "@/lenses/freeform";

const STORAGE_KEY = "freeformResult";

// ── Generic renderer ──────────────────────────────────────────────────────────

function formatKey(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function ValueRenderer({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || value === undefined) return null;

  if (typeof value === "string") {
    return <p className="text-sm text-zinc-700 leading-relaxed">{value}</p>;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return <p className="text-sm font-medium text-zinc-800">{String(value)}</p>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return null;

    // String array → bulleted list
    if (value.every((item) => typeof item === "string")) {
      return (
        <ul className="space-y-1.5">
          {(value as string[]).map((item, i) => (
            <li key={i} className="flex gap-2 text-sm text-zinc-700 leading-relaxed">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
              {item}
            </li>
          ))}
        </ul>
      );
    }

    // Object array → cards
    if (value.every((item) => typeof item === "object" && item !== null && !Array.isArray(item))) {
      return (
        <div className="space-y-2">
          {(value as Record<string, unknown>[]).map((item, i) => (
            <div key={i} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1">
              {Object.entries(item).map(([k, v]) => (
                <div key={k} className="flex gap-2 text-sm">
                  <span className="shrink-0 font-medium text-zinc-500">{formatKey(k)}:</span>
                  <span className="text-zinc-800">
                    {typeof v === "string" ? v : Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }

    // Mixed array — fallback
    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <ValueRenderer key={i} value={item} depth={depth} />
        ))}
      </div>
    );
  }

  // Nested object → recurse
  if (typeof value === "object") {
    return (
      <div className="space-y-4 pl-4 border-l-2 border-zinc-100 mt-2">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <SectionRenderer key={k} sectionKey={k} value={v} depth={depth + 1} />
        ))}
      </div>
    );
  }

  return null;
}

function SectionRenderer({
  sectionKey,
  value,
  depth = 0,
}: {
  sectionKey: string;
  value: unknown;
  depth?: number;
}) {
  const label = formatKey(sectionKey);

  if (depth === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-zinc-900 mb-3">{label}</h2>
        <ValueRenderer value={value} depth={0} />
      </div>
    );
  }

  return (
    <div>
      <h3 className="text-sm font-semibold text-zinc-700 mb-2">{label}</h3>
      <ValueRenderer value={value} depth={depth} />
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FreeformResultPage() {
  const [result, setResult] = useState<FreeformResult | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      setMissing(true);
      return;
    }
    try {
      setResult(JSON.parse(raw) as FreeformResult);
    } catch {
      setMissing(true);
    }
  }, []);

  if (missing) {
    return (
      <main className="min-h-screen bg-zinc-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-zinc-600">No result found.</p>
          <Link href="/intake" className="mt-3 inline-block text-sm text-indigo-600 hover:underline">
            ← Back to intake
          </Link>
        </div>
      </main>
    );
  }

  if (!result) {
    return (
      <main className="min-h-screen bg-zinc-50 flex items-center justify-center">
        <p className="text-zinc-500 text-sm">Loading…</p>
      </main>
    );
  }

  const topSections = Object.entries(result.output);

  return (
    <main className="min-h-screen bg-zinc-50">
      <header className="sticky top-0 z-50 border-b border-zinc-200 bg-white shadow-sm">
        <div className="mx-auto max-w-3xl px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-zinc-900 leading-tight line-clamp-1">
              {result.intake.situation.slice(0, 80)}
              {result.intake.situation.length > 80 ? "…" : ""}
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Free-form · {result.model} · {new Date(result.generated_at).toLocaleTimeString()}
            </p>
          </div>
          <Link href="/intake" className="shrink-0 text-sm text-zinc-500 hover:text-zinc-700">
            ← New decision
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-6 py-8 space-y-4">
        <div className="rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-700">
          Claude chose its own schema for this analysis — sections and field names are model-generated.
        </div>

        {topSections.map(([key, value]) => (
          <SectionRenderer key={key} sectionKey={key} value={value} depth={0} />
        ))}

        <details className="rounded-xl border border-zinc-200 bg-white shadow-sm">
          <summary className="cursor-pointer px-5 py-4 text-sm font-medium text-zinc-500 hover:text-zinc-700">
            Raw JSON output
          </summary>
          <pre className="px-5 pb-5 text-xs text-zinc-600 overflow-auto whitespace-pre-wrap">
            {JSON.stringify(result.output, null, 2)}
          </pre>
        </details>
      </div>
    </main>
  );
}
