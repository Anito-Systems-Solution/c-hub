import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["{apps,packages}/*/test/**/*.test.ts"],
          exclude: ["apps/server/test/**"],
        },
      },
      {
        // Server seam tests run on a real Postgres (DATABASE_URL); each file gets its own fresh database.
        test: {
          name: "integration",
          include: ["apps/server/test/**/*.test.ts"],
          globalSetup: ["apps/server/test/fixtures/database.ts"],
        },
      },
      {
        test: {
          name: "acceptance",
          include: ["tests/acceptance/**/*.test.ts"],
          // The harness (tests/acceptance/harness/): the image, network and Postgres once per run, started by the
          // first useChub() (so a run of repo gates starts nothing), and the failure-bundle and leak-check hooks.
          globalSetup: ["tests/acceptance/harness/global-setup.ts"],
          setupFiles: ["tests/acceptance/harness/failure-bundle.ts"],
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
