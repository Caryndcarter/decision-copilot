import type { LLMProviderName } from "@/types/decision";

/** Providers fanned out when a request arrives with `llm_provider: "all"`. */
export const ALL_PROVIDERS: LLMProviderName[] = ["openai", "anthropic", "gemini"];

export interface FailedProvider {
  provider: LLMProviderName;
  message: string;
}

export interface AllProvidersResult<T> {
  runs: T[];
  failed_providers: FailedProvider[];
}

/**
 * Run a builder across every provider in parallel and tolerate partial failure.
 *
 * Earlier behavior used `Promise.all`, which rejected on the first failure even when other
 * providers had already persisted runs to the DB — leaving the user with an error response
 * and no way to find the runs that did succeed.
 *
 * Now we use `Promise.allSettled` and return both the runs that succeeded and a
 * `failed_providers` list. The route turns "0 runs" into a 500; otherwise it returns 200
 * with the partial result and the UI shows an amber warning naming the failed providers.
 *
 * Pure helper — no I/O, no logging beyond `console.error` for the failed cases.
 */
export async function runForAllProviders<T>(
  build: (provider: LLMProviderName) => Promise<T>,
  providers: readonly LLMProviderName[] = ALL_PROVIDERS
): Promise<AllProvidersResult<T>> {
  const settled = await Promise.allSettled(providers.map((p) => build(p)));
  const runs: T[] = [];
  const failed_providers: FailedProvider[] = [];
  settled.forEach((res, i) => {
    const provider = providers[i];
    if (res.status === "fulfilled") {
      runs.push(res.value);
    } else {
      const message = res.reason instanceof Error ? res.reason.message : String(res.reason);
      console.error(`[Run] Provider ${provider} failed:`, message);
      failed_providers.push({ provider, message });
    }
  });
  return { runs, failed_providers };
}
