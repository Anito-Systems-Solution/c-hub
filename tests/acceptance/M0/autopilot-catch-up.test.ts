import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// #281: quick successive merges cancelled each other's checks, so `required` failed on each and autopilot-post-merge
// skipped their closes. Real case: PRs #269 and #270 merged 13 s apart into milestone/M0-foundations; #270's push
// cancelled #269's acceptance run, #271's push cancelled #270's, and only 8852d3c (#271) went green.
// Recorded real `gh api` responses; how each was made is in the folder's README.md.
const recording = (name: string) => join(repoRoot, "tests/fixtures/recorded/github/autopilot", name);
const GREEN = "8852d3c1465b652404351697539736ce3f8bbc89";
const BRANCH = "milestone/M0-foundations";

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: Record<string, unknown>;
  concurrency?: { group: string; "cancel-in-progress"?: boolean | string };
  jobs: Record<string, { steps: Step[] }>;
}
const load = (name: string) => parse(readFileSync(join(repoRoot, ".github/workflows", name), "utf8")) as Workflow;

function run(command: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout.trim(), logs: jsonLines(result.stderr) };
}
const autopilot = (args: string[]) => run("node", ["scripts/autopilot.mjs", ...args]);
const errors = (logs: Record<string, unknown>[]) => logs.filter((line) => line.level === "error");

test("BUG-281/AC1 No check on a push to main or milestone/** is cancelled by the next merge's push", () => {
  // GitHub cancels a pending run in the same group even with cancel-in-progress off, so a push's group must be its
  // own commit. map-pages deploys the one Pages site: a newer deploy superseding an older one is the point, and the
  // next green merge's catch-up close covers a merge whose map-pages was superseded.
  const pushed = readdirSync(join(repoRoot, ".github/workflows"))
    .filter((name) => name.endsWith(".yml") && name !== "map-pages.yml")
    .map((name) => ({ name, workflow: load(name) }))
    .filter(({ workflow }) => workflow.on["push"] !== undefined);
  expect(pushed.map(({ name }) => name)).toEqual(
    expect.arrayContaining(["acceptance.yml", "required.yml", "test.yml"]),
  );
  for (const { name, workflow } of pushed) {
    const cancels = workflow.concurrency?.["cancel-in-progress"];
    if (workflow.concurrency === undefined || cancels === false) continue;
    expect(cancels, name).toBe("${{ github.event_name == 'pull_request' }}");
    expect(workflow.concurrency.group, name).toBe(
      "${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.sha }}",
    );
  }
});

test("BUG-281/AC2 the green commit closes its own merge and catches up the earlier ones it contains", () => {
  const own = autopilot(["pr-for-commit", "--sha", GREEN, "--branch", BRANCH, "--from", recording("pulls-281.json")]);
  expect(JSON.parse(own.stdout)).toEqual({ issue: 211, pr: 271 });
  const missed = autopilot([
    "missed-closes",
    "--sha",
    GREEN,
    "--branch",
    BRANCH,
    "--from",
    recording("missed-closes.json"),
  ]);
  expect(missed.status).toBe(0);
  // Oldest merge first. Left out: #271 (this commit's own), #242 (merged after, not an ancestor), #261 (its issue was
  // closed after the merge and reopened since), a sync PR and an unmerged PR.
  expect(JSON.parse(missed.stdout)).toEqual([
    { issue: 238, pr: 269, merge_commit: "8abcaae779ba1de4774e6276b8741b985aa425d8" },
    { issue: 213, pr: 270, merge_commit: "3e8d250f6230c887bde0dbcc6a4603aa672e8ef1" },
  ]);
  expect(missed.logs.find((line) => line.event === "autopilot.missed_closes")).toMatchObject({ sha: GREEN, count: 2 });
  expect(errors([...own.logs, ...missed.logs])).toEqual([]);
});

test("BUG-281/AC2 close-ticket closes a caught-up Ticket against the green commit", () => {
  const summary = join(mkdtempSync(join(tmpdir(), "chub-close-")), "summary.md");
  writeFileSync(summary, "Fixed the folder.\n\nMerged as 3e8d250; its own push's checks were cancelled.\n");
  const closed = run("bash", ["scripts/close-ticket.sh", "213", GREEN, summary], {
    GH_RECORDING: recording("close-ticket-catch-up.json"),
    CLOSE_TICKET_IGNORE_RUN_ID: "47549900001",
  });
  expect(closed).toMatchObject({ status: 0, stdout: "Closed #213." });
  expect(errors(closed.logs)).toEqual([]);
});

test("BUG-281/AC2 a GitHub error while catching up fails loudly and closes nothing (sad path)", () => {
  const missed = autopilot([
    "missed-closes",
    "--sha",
    GREEN,
    "--branch",
    BRANCH,
    "--from",
    recording("missed-closes-error.json"),
  ]);
  expect(missed).toMatchObject({ status: 2, stdout: "" });
  expect(errors(missed.logs)).toEqual([
    expect.objectContaining({ event: "autopilot.failed", command: "missed-closes" }),
  ]);
});

test("BUG-281/AC2 on main only the App's bug PRs are caught up", () => {
  const missed = autopilot([
    "missed-closes",
    "--sha",
    GREEN,
    "--branch",
    "main",
    "--from",
    recording("missed-closes-main.json"),
  ]);
  expect(JSON.parse(missed.stdout)).toEqual([
    { issue: 213, pr: 270, merge_commit: "3e8d250f6230c887bde0dbcc6a4603aa672e8ef1" },
  ]);
  expect(errors(missed.logs)).toEqual([]);
});

test("BUG-281/AC2 post-merge runs the catch-up close after its own, behind the kill switch, as the machine user", () => {
  const steps = Object.values(load("autopilot-post-merge.yml").jobs).flatMap((job) => job.steps);
  const own = steps.findIndex((step) => step.name === "Close the Ticket");
  const catchUp = steps.findIndex((step) => step.name === "Close missed Tickets");
  expect(catchUp).toBeGreaterThan(own);
  expect(own).toBeGreaterThan(-1);
  // The own close skips a Ticket a newer commit's catch-up already closed.
  expect(steps[own]?.run).toContain('if [[ "$state" != OPEN ]]');
  // The catch-up runs even when the own close failed, but never past a failed kill switch.
  expect(steps[catchUp - 1]).toMatchObject({ id: "catch-up-switch", run: "node scripts/autopilot.mjs enabled" });
  expect(steps[catchUp]?.if).toBe("${{ !cancelled() && steps.catch-up-switch.outcome == 'success' }}");
  expect(steps[catchUp]?.run).toContain('node scripts/autopilot.mjs missed-closes --sha "$SHA" --branch "$BRANCH"');
  expect(steps[catchUp]?.run).toContain('scripts/close-ticket.sh "$issue" "$SHA"');
  expect(steps[catchUp]?.env?.["GH_TOKEN"]).toBe("${{ secrets.BOT_GITHUB_TOKEN }}");
});
