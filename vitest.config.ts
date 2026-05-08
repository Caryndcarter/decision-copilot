import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Workspace-wide Vitest setup.
 *
 * Tests live under `packages/nextjs/tests/**` and import production code via the same
 * `@/...` path alias the Next.js app uses, so we mirror that resolution here.
 *
 * Scope is intentionally narrow: pure helper modules only. Anything that pulls in
 * `next/server`, `next-auth`, the Mongo driver, or the LLM SDKs is excluded — those
 * belong in integration tests against a running dev server (see `testing/test-api.sh`).
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "packages/nextjs"),
    },
  },
  test: {
    include: ["packages/nextjs/tests/**/*.test.ts"],
    environment: "node",
    globals: false,
    reporters: process.env.CI ? ["default"] : ["default"],
    clearMocks: true,
    restoreMocks: true,
  },
});
