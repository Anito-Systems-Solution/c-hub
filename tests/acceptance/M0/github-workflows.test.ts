import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "./repo-fixture.js";

interface Step {
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, string | number | boolean>;
}

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, { steps: Step[] }>;
}

const files = { record: ".github/workflows/record-fixtures.yml", nightly: ".github/workflows/nightly-live.yml" };
const sandboxSecrets = [
  "TEST_APP_ID",
  "TEST_APP_PRIVATE_KEY",
  "READER_GITHUB_LOGIN",
  "READER_GITHUB_TOKEN",
  "SANDBOX_REPO",
  "SANDBOX_PERSONAL_REPO",
];

function load(file: string): { text: string; workflow: Workflow; steps: Step[] } {
  const text = readFileSync(join(repoRoot, file), "utf8");
  const workflow = parse(text) as Workflow;
  return { text, workflow, steps: Object.values(workflow.jobs).flatMap((job) => job.steps) };
}

/** Every `${{ secrets.X }}` must sit in an `env:` map, or in the `with:` of the App-token action. */
function secretUsesOutsideEnv(steps: Step[]): string[] {
  const misplaced: string[] = [];
  for (const step of steps) {
    const allowedWith = step.uses?.startsWith("actions/create-github-app-token@") === true;
    const places = { run: step.run, if: step.if, with: allowedWith ? undefined : JSON.stringify(step.with ?? {}) };
    for (const [place, text] of Object.entries(places)) {
      if (text?.includes("secrets.") === true) misplaced.push(`${step.id ?? step.uses ?? "step"} ${place}`);
    }
  }
  return misplaced;
}

function envSecrets(steps: Step[]): string[] {
  return steps.flatMap((step) =>
    Object.values(step.env ?? {}).flatMap((value) => /secrets\.(\w+)/.exec(value)?.[1] ?? []),
  );
}

test("M0-14/AC6 Live and record modes are wired for CI", () => {
  const lint = spawnSync("actionlint", Object.values(files), { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const record = load(files.record);
  const nightly = load(files.nightly);
  for (const { steps } of [record, nightly]) {
    expect(secretUsesOutsideEnv(steps)).toEqual([]);
    for (const name of sandboxSecrets) expect(envSecrets(steps)).toContain(name);
  }

  expect(Object.keys(nightly.workflow.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
  expect(nightly.steps.some((step) => step.run?.includes("pnpm test:acceptance:live") === true)).toBe(true);
  expect(nightly.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@") === true)?.with).toMatchObject({
    "retention-days": 7,
  });
  expect(nightly.text).toContain("node scripts/scan-bundle.mjs test-results/failure-bundles/");
  expect(nightly.text).toContain('title="Nightly live GitHub run failed"');

  expect(Object.keys(record.workflow.on)).toEqual(["workflow_dispatch"]);
  expect(record.steps.find((step) => step.id === "app-token")?.with).toMatchObject({
    "app-id": "${{ secrets.AUTOPILOT_APP_ID }}",
    "private-key": "${{ secrets.AUTOPILOT_APP_PRIVATE_KEY }}",
  });
  const opensPr = record.steps.find((step) => step.run?.includes("gh pr create") === true);
  expect(opensPr?.env?.GH_TOKEN).toBe("${{ steps.app-token.outputs.token }}");
  expect(record.steps.some((step) => step.run?.startsWith("scripts/record-fixtures.sh") === true)).toBe(true);
});
