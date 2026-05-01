/**
 * Structured Unified Brief chat: model returns markdown `message` plus optional
 * persist instructions (append/replace lists, replace title/summary/etc.).
 * Server-only.
 */

import "server-only";
import type { DecisionBrief } from "@/types/decision";

const ACTIONS_3 = ["none", "replace", "append"] as const;
const ACTIONS_2 = ["none", "replace"] as const;

/** JSON Schema for getClient(..., { schema }). OpenAI strict: every property is required. */
export const UNIFIED_BRIEF_CHAT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    message: {
      type: "string",
      description:
        "Markdown reply to the user; say what changed if you persisted edits. Do not use [SUGGEST_FORMAT: ...] here when the user only asked to rewrite or edit an existing bullet or paragraph—use key_considerations_action/next_steps_action replace with the full list instead. [SUGGEST_FORMAT] is only for proposing a brand-new appendix-style section.",
    },
    next_steps_action: {
      type: "string",
      enum: [...ACTIONS_3],
      description:
        "If the user rewrites one step, use replace and next_steps_values = full new list (unchanged steps copied verbatim). Otherwise: none + []; append = add strings; replace = full new list.",
    },
    next_steps_values: {
      type: "array",
      items: { type: "string" },
      description: "Strings to append or replace; [] when next_steps_action is none.",
    },
    key_considerations_action: {
      type: "string",
      enum: [...ACTIONS_3],
      description:
        "If the user rewrites one consideration, use replace and key_considerations_values = full new list (unchanged items copied verbatim). Same semantics as next_steps_action otherwise.",
    },
    key_considerations_values: {
      type: "array",
      items: { type: "string" },
      description: "[] when key_considerations_action is none.",
    },
    summary_action: {
      type: "string",
      enum: [...ACTIONS_2],
      description: "none = keep summary. replace = use summary_text as the full new summary.",
    },
    summary_text: {
      type: "string",
      description: "Full new summary when summary_action is replace; otherwise empty string.",
    },
    recommendation_action: {
      type: "string",
      enum: [...ACTIONS_2],
    },
    recommendation_text: {
      type: "string",
      description: "Full new recommendation when recommendation_action is replace; else empty.",
    },
    title_action: {
      type: "string",
      enum: [...ACTIONS_2],
    },
    title_text: {
      type: "string",
      description: "Full new title when title_action is replace; else empty.",
    },
    custom_sections_action: {
      type: "string",
      enum: [...ACTIONS_2],
      description: "none = keep custom_sections. replace = custom_sections is the full new list (max 3).",
    },
    custom_sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          content: { type: "string" },
        },
        required: ["heading", "content"],
        additionalProperties: false,
      },
      description: "When custom_sections_action is none, use []. When replace, full new list (≤3 items).",
    },
  },
  required: [
    "message",
    "next_steps_action",
    "next_steps_values",
    "key_considerations_action",
    "key_considerations_values",
    "summary_action",
    "summary_text",
    "recommendation_action",
    "recommendation_text",
    "title_action",
    "title_text",
    "custom_sections_action",
    "custom_sections",
  ],
  additionalProperties: false,
} as const;

export type UnifiedBriefChatStructured = {
  message: string;
  next_steps_action: (typeof ACTIONS_3)[number];
  next_steps_values: string[];
  key_considerations_action: (typeof ACTIONS_3)[number];
  key_considerations_values: string[];
  summary_action: (typeof ACTIONS_2)[number];
  summary_text: string;
  recommendation_action: (typeof ACTIONS_2)[number];
  recommendation_text: string;
  title_action: (typeof ACTIONS_2)[number];
  title_text: string;
  custom_sections_action: (typeof ACTIONS_2)[number];
  custom_sections: { heading: string; content: string }[];
};

function isAction3(s: string): s is UnifiedBriefChatStructured["next_steps_action"] {
  return ACTIONS_3.includes(s as (typeof ACTIONS_3)[number]);
}

function isAction2(s: string): s is UnifiedBriefChatStructured["summary_action"] {
  return ACTIONS_2.includes(s as (typeof ACTIONS_2)[number]);
}

function normalizeStringList(arr: unknown, maxItems: number): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const x of arr) {
    if (typeof x !== "string") continue;
    const t = x.trim();
    if (!t) continue;
    out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Append without near-duplicates (normalized prefix match). */
function appendDeduped(existing: string[], addition: string[], maxTotal: number): string[] {
  const norm = (s: string) => s.toLowerCase().slice(0, 120);
  const seen = new Set(existing.map(norm));
  const out = [...existing];
  for (const a of addition) {
    const n = norm(a);
    if (seen.has(n)) continue;
    seen.add(n);
    out.push(a);
    if (out.length >= maxTotal) break;
  }
  return out;
}

export function parseUnifiedBriefChatStructured(raw: unknown): UnifiedBriefChatStructured | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const message = typeof o.message === "string" ? o.message : "";
  const nsa = typeof o.next_steps_action === "string" && isAction3(o.next_steps_action) ? o.next_steps_action : null;
  const kca =
    typeof o.key_considerations_action === "string" && isAction3(o.key_considerations_action)
      ? o.key_considerations_action
      : null;
  const sa = typeof o.summary_action === "string" && isAction2(o.summary_action) ? o.summary_action : null;
  const ra =
    typeof o.recommendation_action === "string" && isAction2(o.recommendation_action) ? o.recommendation_action : null;
  const ta = typeof o.title_action === "string" && isAction2(o.title_action) ? o.title_action : null;
  const csa =
    typeof o.custom_sections_action === "string" && isAction2(o.custom_sections_action)
      ? o.custom_sections_action
      : null;
  if (!nsa || !kca || !sa || !ra || !ta || !csa) return null;

  const custom: { heading: string; content: string }[] = [];
  if (Array.isArray(o.custom_sections)) {
    for (const item of o.custom_sections) {
      if (!item || typeof item !== "object") continue;
      const it = item as Record<string, unknown>;
      const heading = typeof it.heading === "string" ? it.heading.trim() : "";
      const content = typeof it.content === "string" ? it.content : "";
      if (!heading && !content.trim()) continue;
      custom.push({ heading: heading || "Section", content });
      if (custom.length >= 3) break;
    }
  }

  return {
    message,
    next_steps_action: nsa,
    next_steps_values: normalizeStringList(o.next_steps_values, 25),
    key_considerations_action: kca,
    key_considerations_values: normalizeStringList(o.key_considerations_values, 25),
    summary_action: sa,
    summary_text: typeof o.summary_text === "string" ? o.summary_text : "",
    recommendation_action: ra,
    recommendation_text: typeof o.recommendation_text === "string" ? o.recommendation_text : "",
    title_action: ta,
    title_text: typeof o.title_text === "string" ? o.title_text : "",
    custom_sections_action: csa,
    custom_sections: custom,
  };
}

export function applyUnifiedBriefStructuredToBrief(
  baseline: DecisionBrief,
  s: UnifiedBriefChatStructured
): { nextBrief: DecisionBrief; changed: boolean } {
  let next: DecisionBrief = { ...baseline };
  let changed = false;

  if (s.title_action === "replace" && s.title_text.trim()) {
    next = { ...next, title: s.title_text.trim() };
    changed = true;
  }

  if (s.summary_action === "replace" && s.summary_text.trim()) {
    next = { ...next, summary: s.summary_text };
    changed = true;
  }

  if (s.recommendation_action === "replace" && s.recommendation_text.trim()) {
    next = { ...next, recommendation: s.recommendation_text };
    changed = true;
  }

  const curKeys = baseline.key_considerations ?? [];
  if (s.key_considerations_action === "replace" && s.key_considerations_values.length > 0) {
    next = { ...next, key_considerations: s.key_considerations_values };
    changed = true;
  } else if (s.key_considerations_action === "append" && s.key_considerations_values.length > 0) {
    const merged = appendDeduped(curKeys, s.key_considerations_values, 25);
    if (merged.length !== curKeys.length || merged.some((v, i) => v !== curKeys[i])) {
      next = { ...next, key_considerations: merged };
      changed = true;
    }
  }

  const curSteps = baseline.next_steps ?? [];
  if (s.next_steps_action === "replace" && s.next_steps_values.length > 0) {
    next = { ...next, next_steps: s.next_steps_values };
    changed = true;
  } else if (s.next_steps_action === "append" && s.next_steps_values.length > 0) {
    const merged = appendDeduped(curSteps, s.next_steps_values, 25);
    if (merged.length !== curSteps.length || merged.some((v, i) => v !== curSteps[i])) {
      next = { ...next, next_steps: merged };
      changed = true;
    }
  }

  if (s.custom_sections_action === "replace") {
    const prev = JSON.stringify(baseline.custom_sections ?? []);
    const nxt = JSON.stringify(s.custom_sections);
    if (prev !== nxt) {
      next = { ...next, custom_sections: s.custom_sections };
      changed = true;
    }
  }

  if (changed) {
    next = { ...next, generated_at: new Date().toISOString() };
  }

  return { nextBrief: next, changed };
}
