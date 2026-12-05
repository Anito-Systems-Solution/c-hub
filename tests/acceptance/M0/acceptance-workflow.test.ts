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
  with?: Record<string, string | number>;
}

interface Job {
  needs?: string;
  "timeout-minutes": number;
  strategy?: { "fail-fast": boolean; "max-parallel"?: number; matrix: Record<string, string> };
  steps: Step[];
}

const file = ".github/workflows/acceptance.yml";
const uses = (step: Step, action: string) => step.uses?.startsWith(`${action}@`) ?? false;

function expectImageJob(image: Job): void {
  expect(image.steps.find((step) => uses(step, "docker/build-push-action"))?.with).toMatchObject({
    "cache-from": "type=gha",
    outputs: expect.stringContaining("type=docker,dest=") as unknown,
  });
  expect(image.steps.some((step) => uses(step, "actions/upload-artifact"))).toBe(true);
  expect(image.steps.find((step) => step.id === "shards")).toMatchObject({
    env: { TOTAL: "${{ vars.ACCEPTANCE_SHARDS || 4 }}" },
  });
}

function expectShardJob(shard: Job): void {
  expect(shard.needs).toBe("image");
  expect(shard.strategy).toMatchObject({ "fail-fast": false, "max-parallel": expect.any(Number) as unknown });
  expect(shard.steps.some((step) => step.run?.startsWith("docker load"))).toBe(true);
  expect(shard.steps.map((step) => step.run)).toContain(
    "pnpm test:acceptance --shard=${{ matrix.shard }}/${{ needs.image.outputs.total }}",
  );
  const scan = shard.steps.findIndex(
    (step) => step.run === "node scripts/scan-bundle.mjs test-results/failure-bundles/",
  );
  const upload = shard.steps.findIndex((step) => uses(step, "actions/upload-artifact"));
  expect(scan).toBeGreaterThan(-1);
  expect(upload).toBeGreaterThan(scan);
  expect(shard.steps[upload]).toMatchObject({
    if: "failure() && steps.scan.outcome == 'success'",
    with: { name: "failure-bundles-${{ matrix.shard }}", "retention-days": 7 },
  });
}

test("M0-13/AC7 The acceptance suite is sharded and fits the PR-check budget", () => {
  const lint = spawnSync("actionlint", [file], { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const { jobs } = parse(readFileSync(join(repoRoot, file), "utf8")) as { jobs: Record<string, Job> };
  for (const [name, job] of Object.entries(jobs)) {
    expect(job["timeout-minutes"], `${name} timeout-minutes`).toBeLessThanOrEqual(15);
  }
  const builds = Object.entries(jobs).filter(([, job]) =>
    job.steps.some((step) => uses(step, "docker/build-push-action")),
  );
  expect(builds.map(([name]) => name)).toEqual(["image"]);
  const { image, acceptance } = jobs;
  if (image === undefined || acceptance === undefined)
    throw new Error("acceptance.yml needs jobs image and acceptance");
  expectImageJob(image);
  expectShardJob(acceptance);
});
