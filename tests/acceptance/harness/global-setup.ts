// Once per `pnpm test:acceptance` run (and once per shard): names the run, and removes what the run started.
// It starts nothing itself: the first `useChub()` starts the image, network and Postgres (run.ts, #211).
// It must not import the vitest runtime (or anything that registers hooks): global setup runs outside the runner.
import type { TestProject } from "vitest/node";
import { planRun, removeRun, type ChubRun } from "./run.js";

declare module "vitest" {
  interface ProvidedContext {
    chubRun: ChubRun;
  }
}

/** Set by the harness's own self-tests, so a child Vitest run reuses its parent's system instead of making one. */
export const inheritedRunVariable = "CHUB_ACCEPTANCE_RUN";

export default function setup(project: TestProject): () => void {
  const inherited = process.env[inheritedRunVariable];
  if (inherited !== undefined) {
    project.provide("chubRun", JSON.parse(inherited) as ChubRun);
    return () => undefined;
  }
  const run = planRun();
  project.provide("chubRun", run);
  return () => {
    removeRun(run);
  };
}
