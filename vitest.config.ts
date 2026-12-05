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
          testTimeout: 60_000,
        },
      },
    ],
  },
});
