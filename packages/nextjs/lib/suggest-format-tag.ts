/**
 * Parse [SUGGEST_FORMAT: ...] from model output. Gemini often wraps tags in **markdown**,
 * which breaks naive regex; normalize before matching. Inner text may contain `]` (e.g.
 * "phases [1–3]") — use bracket-depth matching, not [^\]]+.
 */

export function normalizeSuggestFormatSource(raw: string): string {
  let s = raw.trim();
  const fence = s.match(/^```(?:\w*)?\s*([\s\S]*?)\s*```$/);
  if (fence) s = fence[1].trim();
  s = s.replace(/\uFF3B/g, "[").replace(/\uFF3D/g, "]");
  for (let i = 0; i < 4; i++) {
    const next = s
      .replace(/\*+(\[SUGGEST_FORMAT:)/gi, "$1")
      .replace(/(\])\*+/gi, "$1")
      .replace(/_+(\[SUGGEST_FORMAT:)/gi, "$1")
      .replace(/(\])_+/gi, "$1");
    if (next === s) break;
    s = next;
  }
  return s;
}

/**
 * First `[SUGGEST_FORMAT: ...]` with bracket-balanced closing `]`.
 * Returns inner text and span in `normalized` for stripping.
 */
export function extractBalancedSuggestFormat(normalized: string): { inner: string; start: number; end: number } | null {
  const re = /\[SUGGEST_FORMAT:\s*/i;
  const m = re.exec(normalized);
  if (!m || m.index === undefined) return null;
  const openIdx = m.index;
  let depth = 0;
  for (let j = openIdx; j < normalized.length; j++) {
    const c = normalized[j];
    if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) {
        const inner = stripSuggestInnerJunk(normalized.slice(re.lastIndex, j));
        if (inner.length === 0) return null;
        return { inner, start: openIdx, end: j + 1 };
      }
    }
  }
  return null;
}

function stripSuggestInnerJunk(inner: string): string {
  return inner
    .trim()
    .replace(/^[\s"'「『]+/u, "")
    .replace(/[\s"'」』*_]+$/u, "")
    .replace(/\u201c|\u201d/g, "")
    .trim();
}

/**
 * Balanced tag first; if the model truncated before `]` (common with Gemini / token limits),
 * recover inner text from the remainder of the string so the UI does not show a broken tag
 * in the prose bubble or lightbulb line.
 */
export function extractSuggestFormatSpan(normalized: string): { inner: string; start: number; end: number } | null {
  const balanced = extractBalancedSuggestFormat(normalized);
  if (balanced?.inner && balanced.inner.trim().length > 0) {
    return balanced;
  }

  const re = /\[SUGGEST_FORMAT:\s*/i;
  const m = re.exec(normalized);
  if (!m || m.index === undefined) return null;
  const start = m.index;
  const contentStart = re.lastIndex;
  const after = normalized.slice(contentStart);
  if (after.indexOf("]") !== -1) {
    return null;
  }

  const inner = stripSuggestInnerJunk(after);
  if (inner.length < 2) return null;
  return { inner, start, end: normalized.length };
}

/** Unbracketed `SUGGEST_FORMAT: ...` line/block (fallback). */
function extractUnbracketedSuggestFormat(normalized: string): string | null {
  const unbracketed = normalized.match(/SUGGEST_FORMAT:\s*([\s\S]+?)(?:\n\n|$)/i);
  if (!unbracketed) return null;
  const text = unbracketed[1].replace(/\s+/g, " ").trim().replace(/^[\[\]"']+|[\]\]"']+$/g, "");
  return text.length > 2 ? text : null;
}

/** For reflect API: null means [NO_SUGGESTION] or empty. */
export function parseReflectionSuggestion(raw: string): string | null {
  const s = normalizeSuggestFormatSource(raw);
  if (!s) return null;
  if (/\[NO_SUGGESTION\]/i.test(s) || /^\s*NO_SUGGESTION\s*$/i.test(s)) {
    return null;
  }
  const span = extractSuggestFormatSpan(s);
  if (span?.inner) {
    const text = span.inner.replace(/\s+/g, " ").trim();
    if (text.length > 0) return text;
  }
  return extractUnbracketedSuggestFormat(s);
}

/** For chat UI: split assistant message into optional format phrase and visible body text. */
export function parseFormatSuggestion(content: string): { suggestion: string | null; textContent: string } {
  const normalized = normalizeSuggestFormatSource(content);
  const span = extractSuggestFormatSpan(normalized);
  if (span?.inner) {
    const suggestion = span.inner.replace(/\s+/g, " ").trim();
    if (suggestion.length > 0) {
      const textContent = (normalized.slice(0, span.start) + normalized.slice(span.end))
        .replace(/\s+/g, " ")
        .trim();
      return { suggestion, textContent };
    }
  }
  const unbracketed = extractUnbracketedSuggestFormat(normalized);
  if (unbracketed) {
    const stripped = normalized.replace(/SUGGEST_FORMAT:\s*[\s\S]+?(?:\n\n|$)/i, "").trim();
    return { suggestion: unbracketed, textContent: stripped };
  }
  return { suggestion: null, textContent: content.trim() };
}
