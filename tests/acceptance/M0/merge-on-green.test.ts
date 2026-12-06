import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { ghReplay } from "./gh-replay.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

interface Check {
  name: string;
  workflowName: string;
  status: string;
  conclusion: string;
  attempt?: number;
  startedAt?: string;
}

const script = join(repoRoot, "scripts/merge-on-green.mjs");
const run = (args: string[], input?: string) =>
  execFileSync("node", [script, ...args], { cwd: repoRoot, encoding: "utf8", input });

const pr = { isDraft: false, mergeable: "MERGEABLE", labels: [] as string[] };
const green = (name: string, workflowName = name): Check => ({
  name,
  workflowName,
  status: "COMPLETED",
  conclusion: "SUCCESS",
});
const failed = (attempt = 1): Check => ({ ...green("lint", "quality"), conclusion: "FAILURE", attempt });

/** The step merge-on-green takes for a PR whose required workflows are quality and test. */
function step(
  overrides: { pr?: typeof pr; checks?: Check[]; behindBy?: number; releasesEnabled?: boolean } = {},
): string {
  const input = { pr, checks: [green("lint", "quality"), green("test")], workflows: ["quality", "test"], behindBy: 0 };
  return (JSON.parse(run(["decide"], JSON.stringify({ ...input, ...overrides }))) as { action: string }).action;
}

describe("merge-on-green: no PR waits silently", () => {
  test("a green, up-to-date PR merges; a PR behind main or missing a workflow run is updated", () => {
    expect(step()).toBe("merge");
    expect(step({ behindBy: 3 })).toBe("update");
    expect(step({ checks: [green("test")] })).toBe("update");
  });

  test("running checks wait", () => {
    const running = { ...green("test"), status: "IN_PROGRESS", conclusion: "" };
    expect(step({ checks: [running, green("lint", "quality")] })).toBe("wait");
  });

  test("a first failure is rerun, a second goes to a person, and a green rerun replaces the failure", () => {
    expect(step({ checks: [failed(), green("test")] })).toBe("rerun");
    expect(step({ checks: [failed(2), green("test")] })).toBe("escalate");
    const rerun = { ...green("lint", "quality"), startedAt: "2026-01-01T00:05:00Z" };
    const first = { ...failed(), startedAt: "2026-01-01T00:00:00Z" };
    expect(step({ checks: [first, rerun, green("test")] })).toBe("merge");
  });

  test("Release PRs are left alone until releases are turned on", () => {
    const release = { ...pr, labels: ["autorelease: pending"] };
    expect(step({ pr: release })).toBe("skip");
    expect(step({ pr: release, releasesEnabled: true })).toBe("merge");
    expect(step({ pr: { ...pr, mergeable: "CONFLICTING" } })).toBe("escalate");
    expect(step({ pr: { ...pr, labels: ["one-way-door"] } })).toBe("escalate");
    expect(step({ pr: { ...pr, isDraft: true } })).toBe("skip");
  });

  test("every PR workflow on main is required, and merge-on-green wakes up after each one", () => {
    const required = JSON.parse(run(["workflows"])) as string[];
    expect(required).toEqual(expect.arrayContaining(["acceptance", "pr-title", "quality", "test"]));
    expect(required).not.toContain("merge-on-green");
    const self = parse(readFileSync(join(repoRoot, ".github/workflows/merge-on-green.yml"), "utf8")) as {
      on: { workflow_run: { workflows: string[] } };
    };
    expect([...self.on.workflow_run.workflows].sort()).toEqual(required);
  });
});

interface GhCall {
  line: string;
  token: string;
  body?: string;
}

/** Runs one merge-on-green sweep against a recording in tests/fixtures/recorded/github/merge-on-green. */
function sweep(recordingName: string) {
  const dir = mkdtempSync(join(tmpdir(), "chub-merge-on-green-"));
  // A `gh` on PATH that serves the recording (tests/acceptance/M0/fake-gh.mjs) instead of calling GitHub.
  writeFileSync(join(dir, "gh"), `#!/bin/sh\nexec node "${join(import.meta.dirname, "fake-gh.mjs")}" "$@"\n`);
  chmodSync(join(dir, "gh"), 0o755);
  const result = spawnSync("node", [script], {
    cwd: repoRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH ?? ""}`,
      GH_RECORDING: join(repoRoot, "tests/fixtures/recorded/github/merge-on-green", recordingName),
      GH_CALLS: join(dir, "calls.jsonl"),
      GITHUB_REPOSITORY: "Anito-Systems-Solution/c-hub",
      GH_TOKEN: "workflow-token",
      APP_TOKEN: "app-token",
      OWNER: "owner",
    },
  });
  const callsFile = join(dir, "calls.jsonl");
  const calls = existsSync(callsFile)
    ? readFileSync(callsFile, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as GhCall)
    : [];
  return { status: result.status, logs: jsonLines(result.stdout), calls, stderr: result.stderr };
}

describe("merge-on-green: GitHub refuses a branch update that changes a workflow file (#238)", () => {
  test("BUG-238/AC1 the PR goes to a person with an 'Update branch' comment, and the sweep goes on green", () => {
    const result = sweep("update-refused.json");
    expect(result.status, result.stderr).toBe(0);
    expect(result.logs.filter((line) => line.event === "merge_on_green.failed")).toEqual([]);
    expect(result.logs).toContainEqual(expect.objectContaining({ event: "merge_on_green.update_refused", pr: 234 }));
    const lines = result.calls.map((call) => call.line);
    expect(lines).toContain(
      "api -X POST repos/Anito-Systems-Solution/c-hub/issues/234/labels -f labels[]=ready-for-human",
    );
    const comment = result.calls.find((call) => call.line.startsWith("pr comment 234"));
    expect(comment?.body).toContain("@owner");
    expect(comment?.body).toContain("Update branch");
    expect(comment?.body).toContain("workflow file");
    const updated = result.calls.find((call) => call.line.includes("pulls/232/update-branch"));
    expect(updated?.token).toBe("app-token");
  });

  test("BUG-238/AC2 a PR already with a person stays quiet on later sweeps (sad path)", () => {
    const result = sweep("update-refused-labelled.json");
    expect(result.status, result.stderr).toBe(0);
    expect(result.logs).toContainEqual(expect.objectContaining({ event: "merge_on_green.update_refused", pr: 234 }));
    const lines = result.calls.map((call) => call.line);
    // No new comment, and `ready-for-human` stays on until the branch is up to date.
    expect(lines.filter((line) => /^pr (edit|comment) 234 |issues\/234\/labels/.test(line))).toEqual([]);
  });
});

test("the escalation label lands and lifts with only the `repo` scope (#279, sad path)", () => {
  // `gh pr edit` reads review requests' team and org fields, which need `read:org`: the replayed `gh` refuses it.
  const gh = ghReplay(join(repoRoot, "tests/fixtures/recorded/github/autopilot/gh-merge-on-green.json"));
  const env = { ...process.env, ...gh.env, GITHUB_REPOSITORY: "Anito-Systems-Solution/c-hub", OWNER: "owner" };
  const result = spawnSync("node", [script], { cwd: repoRoot, encoding: "utf8", env });

  expect(result.stdout).not.toContain('"level":"error"');
  expect(result.status).toBe(0);
  const writes = gh.calls().map((call) => call.args.join(" "));
  expect(writes).not.toContainEqual(expect.stringMatching(/^pr edit /));
  const labels = "repos/Anito-Systems-Solution/c-hub/issues";
  expect(writes).toContain(`api -X POST ${labels}/301/labels -f labels[]=ready-for-human`);
  expect(writes).toContain("pr comment 301 --repo Anito-Systems-Solution/c-hub --body-file -");
  expect(writes).toContain(`api -X DELETE ${labels}/302/labels/ready-for-human`);
});

test("the merge token may push workflow files, so PRs that change them still merge (#237, sad path)", () => {
  // The App holds `workflows: write`, but a token that names its permissions gets only those: without it GitHub
  // refuses to merge or update any PR touching `.github/workflows/**` (HTTP 403).
  const workflow = parse(readFileSync(join(repoRoot, ".github/workflows/merge-on-green.yml"), "utf8")) as {
    jobs: Record<string, { steps: { id?: string; with?: Record<string, string> }[] }>;
  };
  const appToken = Object.values(workflow.jobs)
    .flatMap((job) => job.steps)
    .find((step) => step.id === "app-token");
  expect(appToken?.with).toMatchObject({ "permission-workflows": "write" });
});
