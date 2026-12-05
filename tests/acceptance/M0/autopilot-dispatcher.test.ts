import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "./repo-fixture.js";

// Dispatcher and PR-failure wiring: M0-15b/AC6 and AC7.

interface Step {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
}
interface Job {
  if?: string;
  needs?: string | string[];
  "runs-on"?: string;
  uses?: string;
  with?: Record<string, unknown>;
  secrets?: string;
  strategy?: { "fail-fast"?: boolean; "max-parallel"?: number | string; matrix?: Record<string, unknown> };
  steps?: Step[];
}
interface Workflow {
  on: Record<string, Record<string, unknown> | null>;
  permissions: Record<string, string>;
  concurrency?: { group: string; "cancel-in-progress"?: boolean };
  jobs: Record<string, Job>;
}

const DISPATCHER = ".github/workflows/autopilot.yml";
const PR_FAILED = ".github/workflows/autopilot-pr-failed.yml";
const TICKET = ".github/workflows/autopilot-ticket.yml";
const load = (file: string) => parse(readFileSync(join(repoRoot, file), "utf8")) as Workflow;

const ENABLED = "node scripts/autopilot.mjs enabled";
const FAILED_MARKER = "<!-- autopilot:attempt failed -->";
const commandIndex = (steps: Step[], command: string) =>
  steps.findIndex((step) => step.run?.includes(command) === true);

const MARKING = /autopilot:attempt failed|--remove-label in-progress|--add-label ready-for-human|gh pr ready/;
const stepsOf = (file: string, job: string) => load(file).jobs[job]?.steps ?? [];
const dispatch = () => stepsOf(DISPATCHER, "dispatch");
const prFailed = () => stepsOf(PR_FAILED, "mark");
function build(): Job {
  const job = load(DISPATCHER).jobs["build"];
  if (job === undefined) throw new Error(`${DISPATCHER} has no build job`);
  return job;
}
function stepById(steps: Step[], id: string): Step {
  const step = steps.find((each) => each.id === id);
  if (step === undefined) throw new Error(`no step ${id}`);
  return step;
}

function expectLintClean(): void {
  const lint = spawnSync("actionlint", [DISPATCHER, PR_FAILED, TICKET], { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);
}

/** Hourly, an issue closing, a PR closing into an integration branch, and on demand (optional max). */
function expectTriggers(): void {
  const { on, concurrency } = load(DISPATCHER);
  expect(on["schedule"]).toEqual([{ cron: expect.stringMatching(/^\d{1,2} \* \* \* \*$/) as unknown }]);
  expect(on["issues"]).toEqual({ types: ["closed"] });
  expect(on["pull_request"]).toEqual({ types: ["closed"], branches: ["milestone/**"] });
  expect(on["workflow_dispatch"]).toMatchObject({ inputs: { max: { type: "number", required: false } } });
  expect(concurrency).toEqual({ group: "autopilot-dispatch", "cancel-in-progress": false });
}

/** One job per selected item, none cancelling the others. */
function expectMatrix(): void {
  const job = build();
  expect(job["runs-on"]).toBe("ubuntu-latest");
  expect(String(job.steps?.[0]?.run)).toContain("gh workflow run autopilot-ticket.yml");
  expect(job.strategy).toEqual({
    "fail-fast": false,
    "max-parallel": "${{ fromJSON(needs.dispatch.outputs.count) }}",
    matrix: { include: "${{ fromJSON(needs.dispatch.outputs.matrix) }}" },
  });
}

/** Every job runs on a standard GitHub-hosted runner, including the jobs of the called workflow. */
function expectRunners(): void {
  for (const file of [DISPATCHER, PR_FAILED, TICKET]) {
    const workflow = load(file);
    for (const access of Object.values(workflow.permissions)) expect(["read", "none"], file).toContain(access);
    const jobs = Object.entries(workflow.jobs).filter(([, job]) => job.uses === undefined);
    for (const [name, job] of jobs) expect(job["runs-on"], `${file} ${name}`).toBe("ubuntu-latest");
    const runs = jobs.flatMap(([, job]) => job.steps ?? []).map((step) => step.run ?? "");
    for (const run of runs) expect(run, `${file}: no expression in run:`).not.toContain("${{");
  }
}

/** Kill switch, sweep, caps, selection; a reached cap writes both numbers and stops before selection. */
function expectDispatchOrder(): void {
  const commands = [ENABLED, "autopilot.mjs sweep", "autopilot.mjs caps", "autopilot.mjs select --max"];
  const order = commands.map((command) => commandIndex(dispatch(), command));
  for (const index of order) expect(index).toBeGreaterThanOrEqual(0);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  const caps = stepById(dispatch(), "caps");
  expect(caps.run).toContain("autopilot.cap_reached");
  expect(caps.run).toMatch(/\.runs[\s\S]*\.spent_usd[\s\S]*GITHUB_STEP_SUMMARY/);
  expect(stepById(dispatch(), "select").if).toContain("steps.caps.outputs.allowed != '0'");
  // A failed sweep is logged and replaced by an empty plan, so the caps and selection still run.
  const sweep = String(stepById(dispatch(), "sweep").run);
  for (const part of ["autopilot.sweep_failed", `echo '{"actions":[],"paused":false}'`]) expect(sweep).toContain(part);
}

/** Only failed `required` runs of ticket/* and bug/* autopilot PRs; the failure-marking steps always run. */
function expectPrFailedMarking(): void {
  const workflow = load(PR_FAILED);
  expect(workflow.on["workflow_run"]).toEqual({ workflows: ["required"], types: ["completed"] });
  const gate = String(workflow.jobs["mark"]?.if);
  for (const rule of ["conclusion == 'failure'", "head_branch, 'ticket/')", "head_branch, 'bug/')"])
    expect(gate).toContain(rule);
  const marking = prFailed().filter((step) => MARKING.test(step.run ?? ""));
  expect(marking).toHaveLength(3);
  for (const step of marking) expect(step.if, step.name).toMatch(/^always\(\)/);
  for (const line of [FAILED_MARKER, "Reason: ", "PR: #", "Run: ", "required / all-checks"])
    expect(marking[0]?.run).toContain(line);
  expect(stepById(prFailed(), "resolve").run).toContain("${APP_SLUG}[bot]");
}

test("M0-15b/AC6 The dispatcher workflow is wired safely", () => {
  expectLintClean();
  expectTriggers();
  expectMatrix();
  expectRunners();
  expectDispatchOrder();
  expectPrFailedMarking();
});

/** Retry items (`attempts` said {"next":"retry"}) build at high effort on their previous PR; first builds at medium. */
function expectEffortMapping(): void {
  const start = build().steps?.[0];
  expect(start?.env).toMatchObject({
    ISSUE: "${{ matrix.issue }}",
    EFFORT: "${{ matrix.next == 'retry' && 'high' || 'medium' }}",
    RETRY: "${{ matrix.next == 'retry' }}",
  });
  expect(String(start?.env?.["PR"])).toContain("matrix.pr");
  for (const input of ["issue", "effort", "retry", "pr"]) expect(String(start?.run)).toContain(`-f ${input}=`);
  const inputs = load(TICKET).on["workflow_dispatch"]?.["inputs"] as Record<string, Record<string, unknown>>;
  expect(inputs["retry"]).toMatchObject({ type: "boolean", default: false });
  expect(inputs["pr"]).toMatchObject({ type: "string" });
  // A first attempt that never published has no PR: its retry builds fresh rather than failing before the claim.
  const retry = stepById(stepsOf(TICKET, "prepare"), "retry");
  expect(retry.run).toContain("building fresh");
  expect(retry.run).not.toMatch(/exit 1/);
}

/** Before the caps and the matrix; disabled writes autopilot.disabled to the summary and exits 0. */
function expectDispatcherKillSwitch(): void {
  const steps = dispatch();
  const enabled = commandIndex(steps, ENABLED);
  expect(enabled).toBeGreaterThanOrEqual(0);
  for (const step of steps.slice(0, enabled))
    expect(step.uses).toMatch(/^actions\/(checkout|create-github-app-token)@/);
  expect(enabled).toBeLessThan(commandIndex(steps, "autopilot.mjs caps"));
  const run = String(steps[enabled]?.run);
  for (const part of ["autopilot.disabled", "GITHUB_STEP_SUMMARY"]) expect(run).toContain(part);
  expect(run.trim().endsWith("exit 0")).toBe(true);
  for (const step of steps.slice(enabled + 1).filter((each) => each.run !== undefined))
    expect(step.if, step.name).toContain("steps.enabled.outputs.enabled == 'true'");
  expect(build().needs).toBe("dispatch");
  expect(build().if).toContain("needs.dispatch.outputs.count");
}

/** pr-failed checks the switch before it writes the failure comment, and marking never passes a closed switch. */
function expectPrFailedKillSwitch(): void {
  const steps = prFailed();
  const enabled = steps.findIndex((step) => step.run === ENABLED);
  const comment = commandIndex(steps, FAILED_MARKER);
  expect(enabled).toBeGreaterThanOrEqual(0);
  expect(enabled).toBeLessThan(comment);
  expect(steps[comment]?.if).toContain("steps.enabled.outcome == 'success'");
  expect(load(PR_FAILED).jobs["mark"]?.if).toContain("vars.CHUB_AUTOPILOT_ENABLED == 'true'");
}

test("M0-15b/AC7 Retries run at high effort and the dispatcher honours the kill switch", () => {
  expectEffortMapping();
  expectDispatcherKillSwitch();
  expectPrFailedKillSwitch();
});
