import type { ResearchSection } from "@/types/decision";

const DELIM = "\nRESEARCH_SECTIONS_JSON\n";

function validateSections(raw: unknown): ResearchSection[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: ResearchSection[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") return null;
    const h = (row as { heading?: unknown }).heading;
    const b = (row as { body?: unknown }).body;
    if (typeof h !== "string" || typeof b !== "string") return null;
    const heading = h.trim() || "Section";
    const body = b.trim();
    if (!body) continue;
    out.push({ heading, body });
  }
  return out.length ? out : null;
}

/** Strip optional ```json ... ``` wrapper the model sometimes adds */
function unwrapJsonFence(s: string): string {
  const t = s.trim();
  if (!t.startsWith("```")) return t;
  const lines = t.split("\n");
  if (lines.length < 2) return t;
  const first = lines[0].replace(/^```\w*/, "").trim();
  if (first) return t;
  const last = lines[lines.length - 1].trim();
  if (last !== "```") return t;
  return lines.slice(1, -1).join("\n").trim();
}

/**
 * Split assistant reply into chat-visible markdown and optional structured sections.
 * Expected trailer (after delimiter): {"sections":[{"heading":"...","body":"..."}, ...]}
 */
export function splitResearchStructuredResponse(raw: string): {
  displayContent: string;
  sections: ResearchSection[] | null;
} {
  const idx = raw.lastIndexOf(DELIM);
  if (idx === -1) {
    return { displayContent: raw.trimEnd(), sections: null };
  }

  const displayContent = raw.slice(0, idx).trimEnd();
  let jsonPart = raw.slice(idx + DELIM.length).trim();
  jsonPart = unwrapJsonFence(jsonPart);

  try {
    const parsed = JSON.parse(jsonPart) as { sections?: unknown };
    const sections = validateSections(parsed.sections);
    return { displayContent, sections };
  } catch {
    return { displayContent: raw.trimEnd(), sections: null };
  }
}

/** When the model omits JSON, show the whole reply as one section in the panel. */
export function fallbackResearchSections(displayContent: string): ResearchSection[] {
  const body = displayContent.trim() || "(No content.)";
  return [{ heading: "Answer", body }];
}

const MAX_SECTION_BODY = 12000;
const MAX_SECTIONS = 12;

export function clampResearchSections(sections: ResearchSection[]): ResearchSection[] {
  return sections.slice(0, MAX_SECTIONS).map((s) => ({
    heading: s.heading.slice(0, 200),
    body: s.body.length > MAX_SECTION_BODY ? `${s.body.slice(0, MAX_SECTION_BODY)}…` : s.body,
  }));
}
