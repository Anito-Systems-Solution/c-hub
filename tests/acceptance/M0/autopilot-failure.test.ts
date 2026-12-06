import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// #302 (AE-05): a failed attempt says why, the retry's brief carries it, and `pnpm check:all` runs CI's checks.
const recordings = join(repoRoot, "tests/fixtures/recorded/github/autopilot");

function node(script: string, args: string[]) {
  const result = spawnSync("node", [script, ...args], { cwd: repoRoot, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout.trim(), logs: jsonLines(result.stderr) };
}
const autopilot = (args: string[]) => node("scripts/autopilot.mjs", args);
const details = (args: string[], recording: string) =>
  autopilot(["failure-details", ...args, "--from", join(recordings, recording)]);

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  services?: Record<string, { image: string }>;
  env?: Record<string, string>;
  steps: Step[];
}
const workflow = (name: string) =>
  parse(readFileSync(join(repoRoot, `.github/workflows/${name}.yml`), "utf8")) as { jobs: Record<string, Job> };
function jobOf(name: string, job: string): Job {
  const found = workflow(name).jobs[job];
  if (!found) throw new Error(`${name}.yml has no job ${job}`);
  return found;
}
function stepOf(job: Job, name: string): Step {
  const found = job.steps.find((step) => step.name === name || step.id === name);
  if (!found) throw new Error(`no step ${name}`);
  return found;
}
const runOf = (job: Job, name: string) => stepOf(job, name).run ?? "";
const build = jobOf("autopilot-ticket", "build");

/** The marker comment the release job writes, built the way its shell does. */
const marker = (reason: string, run: string, text: string) =>
  `<!-- autopilot:attempt failed -->\nAutopilot attempt failed.\n\nReason: ${reason}\nRun: ${run}\n${text ? `\n${text}\n` : ""}`;

test("AE-05/AC1 a failed run's marker names the failed step and its last error lines (run 47622901569)", () => {
  const result = details(["--run", "47622901569"], "failure-details-run.json");
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("Failed step: publish › Apply the commits");
  expect(result.stdout).toContain("error: tests/acceptance/M0/server.test.ts: patch does not apply");
  // Lines that say nothing about why (exit codes, deprecations, post-job cleanup) stay out.
  expect(result.stdout).not.toMatch(/exit code|deprecated|Post job cleanup|\d{4}-\d\d-\d\dT/);
});

test("AE-05/AC2 a red PR's marker names its failing checks, not superseded or pending ones", () => {
  const result = details(
    ["--sha", "b4975bed836ff7a47618a9744f0fe7cfa5357630", "--self", "all-checks"],
    "failure-details-sha.json",
  );
  expect(result.status).toBe(0);
  expect(result.stdout.split("\n")[0]).toBe("Failing checks: lint");
  expect(result.stdout).toContain("Failed step: lint › Run pnpm lint");
  expect(result.stdout).toContain("'unused' is assigned a value but never used");
  expect(result.stdout).not.toContain("\u001b[");
});

test("AE-05/AC3 details GitHub can't give leave the marker as it was and never fail the release (sad path)", () => {
  const result = details(["--run", "1"], "failure-details-run.json");
  expect(result).toMatchObject({ status: 0, stdout: "" });
  expect(result.logs.find((line) => line.event === "autopilot.failure_details.missing")).toBeDefined();
});

test("AE-05/AC4 the retry's brief carries the last failure's reason and details", () => {
  const text = details(["--run", "47622901569"], "failure-details-run.json").stdout;
  const dir = mkdtempSync(join(tmpdir(), "previous-failure-"));
  const trusted = join(dir, "trusted.json");
  const comments = [
    { author: "oryznai-ai", body: marker("Claude produced no commits.", "https://example.test/1", "") },
    { author: "anthonykewl20", body: "A person's note." },
    {
      author: "oryznai-ai",
      body: marker("Publishing the build (push, PR or auto-merge) failed.", "https://example.test/2", text),
    },
  ];
  writeFileSync(trusted, JSON.stringify({ comments, dropped: 0 }));
  const brief = autopilot(["previous-failure", "--trusted", trusted]);
  expect(brief.status).toBe(0);
  expect(brief.stdout).toContain("Reason: Publishing the build");
  expect(brief.stdout).toContain("Failed step: publish › Apply the commits");
  expect(brief.stdout).toContain("patch does not apply");
  expect(brief.stdout).not.toContain("Claude produced no commits.");
  writeFileSync(trusted, JSON.stringify({ comments: [], dropped: 0 }));
  expect(autopilot(["previous-failure", "--trusted", trusted]).stdout).toBe("Unknown.");
  // The workflows wire it: both markers carry the details, and the retry reads them through previous-failure.
  const release = runOf(jobOf("autopilot-ticket", "release"), "Release the claim");
  expect(release).toContain('failure-details --run "$GITHUB_RUN_ID"');
  expect(release).toMatch(/"\$run_url" "\$details"/);
  const prFailed = runOf(jobOf("autopilot-pr-failed", "mark"), "Mark the attempt failed");
  expect(prFailed).toContain('failure-details --sha "$HEAD_SHA" --self all-checks');
  expect(prFailed).toMatch(/"\$FAILED_RUN" "\$details"/);
  expect(runOf(build, "Bring the previous failure")).toContain("autopilot.mjs previous-failure");
});

test("AE-05/AC5 publish can push workflow changes and applies onto the commit Claude built on", () => {
  const publish = jobOf("autopilot-ticket", "publish");
  expect(stepOf(publish, "app-token").with).toMatchObject({ "permission-workflows": "write" });
  expect(runOf(publish, "Apply the commits")).toContain('base=$(cat "$RUNNER_TEMP/patch/base-sha")');
  expect(runOf(build, "Export the commits")).toContain('git rev-parse "$base" > "$RUNNER_TEMP/patch/base-sha"');
});

test("AE-05/AC6 the build runner has the tools CI's checks need, and the brief runs pnpm check:all", () => {
  const testJob = jobOf("test", "test");
  expect(build.services?.postgres?.image).toBe(testJob.services?.postgres?.image);
  expect(build.env?.DATABASE_URL).toBe(testJob.env?.DATABASE_URL);
  const uses = build.steps.map((step) => step.uses ?? "");
  expect(uses.some((use) => use.startsWith("astral-sh/setup-uv@"))).toBe(true);
  expect(uses.some((use) => use.startsWith("actions/cache@"))).toBe(true);
  const runs = build.steps.map((step) => step.run ?? "").join("\n");
  expect(runs).toContain("actionlint");
  expect(runs).toContain("playwright install --with-deps chromium");
  expect(String(stepOf(build, "claude").with?.prompt)).toContain("pnpm check:all --base origin/");
});

test("AE-05/AC7 pnpm check:all runs every pnpm check the PR workflows run, in quality.yml's order", () => {
  const listed = node("scripts/check-all.mjs", ["--list"])
    .stdout.split("\n")
    .map((line) => {
      const [name = "", command = ""] = line.split("\t");
      return { name, script: /^pnpm (\S+)/.exec(command)?.[1] ?? "" };
    });
  const scripts = listed.map(({ script }) => script);
  const prWorkflows = ["quality", "test", "test-python", "layout", "lifted", "acceptance"];
  const ran = prWorkflows.flatMap((name) =>
    Object.values(workflow(name).jobs).flatMap((job) =>
      job.steps.flatMap((step) => [...(step.run ?? "").matchAll(/^pnpm (\S+)/gm)].map((match) => match[1] ?? "")),
    ),
  );
  const checks = [...new Set(ran)].filter((script) => !["install", "exec", "build"].includes(script));
  for (const script of checks) expect(scripts, `pnpm ${script}`).toContain(script);
  // test-python.yml runs pytest through uv in workers/graph; check:all runs the same tests through py:test.
  expect(scripts).toContain("py:test");
  const qualityJobs = Object.keys(workflow("quality").jobs);
  const names = listed.map(({ name }) => name);
  expect(names.filter((name) => qualityJobs.includes(name))).toEqual(
    qualityJobs.filter((name) => names.includes(name)),
  );
});
