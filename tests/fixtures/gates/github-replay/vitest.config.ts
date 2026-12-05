// Runs the deliberately failing replay scenario in a child Vitest process (M0-14 self-test); never part of the suite.
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: resolve(import.meta.dirname, "../../../.."),
    include: ["tests/fixtures/gates/github-replay/*.test.ts"],
    globalSetup: ["tests/acceptance/harness/global-setup.ts"],
    setupFiles: ["tests/acceptance/harness/failure-bundle.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
