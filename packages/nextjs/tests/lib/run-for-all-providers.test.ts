import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ALL_PROVIDERS,
  runForAllProviders,
  type FailedProvider,
} from "@/lib/run-for-all-providers";
import type { LLMProviderName } from "@/types/decision";

/**
 * `runForAllProviders` is the partial-failure boundary for any "All providers" request
 * (intake, rerun_posture, rerun_freeform). The route turns a non-empty `runs` array into
 * a 200 response and an empty array into a 500. Anything that touches that contract
 * needs to keep these three behaviors stable, because the user-visible UX (amber banner
 * vs. hard error) hangs off this single helper.
 *
 * `console.error` is silenced because the helper logs each rejection by design — we
 * don't want that noise in the test output.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

interface FakeRun {
  provider: LLMProviderName;
  run_id: string;
}

describe("runForAllProviders", () => {
  it("happy path: every provider succeeds → all runs returned, zero failures", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { runs, failed_providers } = await runForAllProviders<FakeRun>(async (p) => ({
      provider: p,
      run_id: `run-${p}`,
    }));

    expect(runs).toHaveLength(ALL_PROVIDERS.length);
    expect(runs.map((r) => r.provider).sort()).toEqual([...ALL_PROVIDERS].sort());
    expect(failed_providers).toEqual<FailedProvider[]>([]);
    // No rejections → no error logging.
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("partial failure: one provider rejects → other runs survive and rejection is reported with its message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { runs, failed_providers } = await runForAllProviders<FakeRun>(async (p) => {
      if (p === "openai") {
        throw new Error("HTTP_429: You exceeded your current quota");
      }
      return { provider: p, run_id: `run-${p}` };
    });

    // Two provider runs survived (anthropic + gemini).
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.provider).sort()).toEqual(["anthropic", "gemini"]);

    // The single failure is named, with the original error message preserved verbatim
    // (the route renders `${provider} (${message})` so we assert on both fields).
    expect(failed_providers).toHaveLength(1);
    expect(failed_providers[0].provider).toBe("openai");
    expect(failed_providers[0].message).toContain("HTTP_429");
    expect(failed_providers[0].message).toContain("exceeded your current quota");
  });

  it("total failure: every provider rejects → 0 runs and a failure entry per provider (route turns this into a 500)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { runs, failed_providers } = await runForAllProviders<FakeRun>(async (p) => {
      throw new Error(`${p} is offline`);
    });

    expect(runs).toEqual([]);
    expect(failed_providers).toHaveLength(ALL_PROVIDERS.length);
    expect(failed_providers.map((f) => f.provider).sort()).toEqual([...ALL_PROVIDERS].sort());
    for (const f of failed_providers) {
      expect(f.message).toBe(`${f.provider} is offline`);
    }
  });
});
