import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// Recorded real `gh api` responses from this repo; how each was made is in the folder's README.md.
const recordings = join(repoRoot, "tests/fixtures/recorded/github/autopilot");
const recording = (name: string) => join(recordings, name);
const NOW = "2026-12-05T16:30:00Z";

function autopilot(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync("node", ["scripts/autopilot.mjs", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, AUTOPILOT_OWNER: "", ...env },
  });
  return { status: result.status, stdout: result.stdout.trim(), logs: jsonLines(result.stderr) };
}
const event = (logs: Record<string, unknown>[], name: string) => logs.find((line) => line.event === name);
const stdoutOf = (result: { status: number | null; stdout: string }) => {
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout) as unknown;
};
const select = (name: string, max = "3", env: Record<string, string> = {}) =>
  autopilot(["select", "--max", max, "--now", NOW, "--from", recording(name)], env);
const caps = (name: string, env: Record<string, string> = {}) =>
  autopilot(["caps", "--now", NOW, "--from", recording(name)], env);

test("M0-15b/AC1 the frontier comes first in Spec order; bugs fill the slots left (ADR 0031)", () => {
  const result = select("select-frontier.json");
  expect(stdoutOf(result)).toEqual([
    { issue: 20, kind: "ticket", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
    { issue: 21, kind: "ticket", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
    { issue: 219, kind: "bug", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
  ]);
  const selected = event(result.logs, "autopilot.selected");
  expect(selected).toMatchObject({ count: 3 });
  expect(selected?.skipped).toEqual(
    expect.arrayContaining([
      { issue: 198, reason: "not-ready" },
      { issue: 19, reason: "ready-for-human" },
      { issue: 22, reason: "blocked" },
      { issue: 29, reason: "assigned" },
    ]),
  );
  // With no slot left after the frontier, the bug waits.
  const full = select("select-frontier.json", "2");
  expect(stdoutOf(full)).toEqual([expect.objectContaining({ issue: 20 }), expect.objectContaining({ issue: 21 })]);
  expect(event(full.logs, "autopilot.selected")?.skipped).toContainEqual({ issue: 219, reason: "max-reached" });
});

test("AE-12 the model test alternates frontier Tickets by number, and is off without the variable", () => {
  const modelsOf = (env: Record<string, string>) =>
    (stdoutOf(select("select-frontier.json", "3", env)) as { issue: number; model: string }[]).map(
      ({ issue, model }) => [issue, model],
    );
  // Off (unset, or anything but "true"): every build stays on Opus.
  const allOpus = [
    [20, "claude-opus-5-5"],
    [21, "claude-opus-5-5"],
    [219, "claude-opus-5-5"],
  ];
  expect(modelsOf({ AUTOPILOT_MODEL_TEST: "" })).toEqual(allOpus);
  expect(modelsOf({ AUTOPILOT_MODEL_TEST: "yes" })).toEqual(allOpus);
  // On: odd Tickets on Sonnet, even on Opus; the bug stays on Opus, so Tickets are compared with Tickets.
  const on = select("select-frontier.json", "3", { AUTOPILOT_MODEL_TEST: "true" });
  expect(modelsOf({ AUTOPILOT_MODEL_TEST: "true" })).toEqual([
    [20, "claude-opus-5-5"],
    [21, "claude-sonnet-5-5"],
    [219, "claude-opus-5-5"],
  ]);
  expect(event(on.logs, "autopilot.selected")).toMatchObject({ model_test: true });
});

test("M0-15b/AC1 a red integration branch's bug still comes first (ADR 0031)", () => {
  // #226 is the sweep's red-branch bug for M0, filed after #219, a ready bug in M1.
  const one = select("select-red-branch.json", "1");
  expect(stdoutOf(one)).toEqual([
    { issue: 226, kind: "bug", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
  ]);
  expect(event(one.logs, "autopilot.selected")?.skipped).toEqual(
    expect.arrayContaining([
      { issue: 20, reason: "integration-red" },
      { issue: 21, reason: "integration-red" },
      { issue: 219, reason: "max-reached" },
    ]),
  );
  // The red milestone's Tickets wait; a bug in another milestone takes a slot left.
  expect(stdoutOf(select("select-red-branch.json"))).toEqual([
    expect.objectContaining({ issue: 226 }),
    expect.objectContaining({ issue: 219 }),
  ]);
});

test("M0-15b/AC2 the run cap stops the dispatcher (sad path)", () => {
  const result = caps("caps-run-cap.json", { AUTOPILOT_DAILY_RUN_CAP: "40" });
  expect(stdoutOf(result)).toMatchObject({ allowed: 0, reason: "run-cap", runs: 40 });
  expect(event(result.logs, "autopilot.cap_reached")).toMatchObject({ runs: 40, spent_usd: 3.72 });
});

test("M0-15b/AC3 the spend cap stops the dispatcher (sad path)", () => {
  const result = caps("caps-spend-cap.json", { AUTOPILOT_DAILY_SPEND_CAP_USD: "25" });
  expect(stdoutOf(result)).toEqual({ allowed: 0, reason: "spend-cap", runs: 4, spent_usd: 25.4 });
  expect(event(result.logs, "autopilot.cap_reached")).toMatchObject({ runs: 4, spent_usd: 25.4 });
});

test("M0-15b/AC4 under the caps, the remaining room limits parallelism", () => {
  const env = { AUTOPILOT_DAILY_RUN_CAP: "40", AUTOPILOT_MAX_PARALLEL: "3", AUTOPILOT_DAILY_SPEND_CAP_USD: "25" };
  const result = caps("caps-room.json", env);
  expect(stdoutOf(result)).toEqual({ allowed: 2 });
  expect(event(result.logs, "autopilot.caps")).toMatchObject({ runs: 38, spent_usd: 3.72, allowed: 2 });
  // With more room left than the parallel limit, the limit wins.
  expect(stdoutOf(caps("caps-room.json", { ...env, AUTOPILOT_DAILY_RUN_CAP: "100" }))).toEqual({ allowed: 3 });
});

test("M0-15b/AC5 one failure means retry; two mean step aside (sad path)", () => {
  const attempts = (issue: string, name: string, env: Record<string, string> = {}) =>
    autopilot(["attempts", "--issue", issue, "--from", recording(name)], env);
  // An infra marker, a first conflict marker and an untrusted author's marker are not counted.
  expect(stdoutOf(attempts("20", "attempts-build.json"))).toEqual({ next: "build" });
  expect(stdoutOf(attempts("214", "attempts-retry.json"))).toEqual({ next: "retry", pr: 215 });
  const reason = "Publishing the build (push, PR or auto-merge) failed.";
  const stepAside = attempts("214", "attempts-step-aside.json");
  expect(stdoutOf(stepAside)).toEqual({
    next: "step-aside",
    reasons: [reason, reason],
    notify: "Anito-Systems-Solution",
  });
  expect(event(stepAside.logs, "autopilot.attempts")).toMatchObject({ issue: 214, failures: 2, next: "step-aside" });
  expect(stdoutOf(attempts("214", "attempts-step-aside.json", { AUTOPILOT_OWNER: "anthonykewl20" }))).toMatchObject({
    notify: "anthonykewl20",
  });
});

test("M0-15b/AC10 autopilot-script Tickets are serialized and untrusted bugs are skipped", () => {
  const result = select("select-serialized.json");
  expect(stdoutOf(result)).toEqual([
    { issue: 20, kind: "ticket", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
    { issue: 29, kind: "ticket", next: "build", pr: null, effort: "medium", model: "claude-opus-5-5" },
  ]);
  expect(event(result.logs, "autopilot.selected")?.skipped).toEqual(
    expect.arrayContaining([
      { issue: 57, reason: "untrusted-author" },
      { issue: 30, reason: "serialized-autopilot" },
    ]),
  );
});

test("M0-15b/AC8 infrastructure failures don't use an attempt (sad path)", () => {
  const classify = (run: string, extra: string[] = []) =>
    autopilot(["classify-failure", "--run", run, "--now", NOW, "--from", recording("classify-runs.json"), ...extra]);
  const inAnHour = "infra next=2026-12-05T17:30:00.000Z";
  // A usage limit and a 529 in the execution file, and a runner that lost the server.
  const usageLimit = classify("47540000001");
  expect(usageLimit.stdout).toBe(inAnHour);
  expect(event(usageLimit.logs, "autopilot.failure_classified")).toMatchObject({ issue: 20, reason: "usage-limit" });
  expect(event(usageLimit.logs, "autopilot.infra_backoff")).toMatchObject({ issue: 20, delay_hours: 1 });
  expect(classify("47540000002").stdout).toBe(inAnHour);
  expect(classify("47540000003").stdout).toBe(inAnHour);
  // Failing tests and a `timeout-minutes` stop are the Agent's attempts.
  expect(classify("47535712817").stdout).toBe("attempt");
  const timedOut = classify("47540000005");
  expect(timedOut).toMatchObject({ status: 0, stdout: "attempt" });
  expect(event(timedOut.logs, "autopilot.failure_classified")).toMatchObject({ reason: "timeout-minutes" });
  // Each earlier infra marker on the issue doubles the wait: two earlier ones mean 4 hours.
  expect(classify("47540000001", ["--issue", "19"]).stdout).toBe("infra next=2026-12-05T20:30:00.000Z");
  const attempts = autopilot(["attempts", "--issue", "20", "--from", recording("attempts-infra.json")]);
  expect(stdoutOf(attempts)).toEqual({ next: "build" });
});

const sweep = (name: string) =>
  autopilot(["sweep", "--dry-run", "--now", NOW, "--from", recording(name)], { GITHUB_RUN_ID: "1" });

test("M0-15b/AC9 the sweep frees stuck work and never stops the line (sad path)", () => {
  const result = sweep("sweep-stuck.json");
  const plan = stdoutOf(result) as { actions: Record<string, unknown>[]; paused: boolean };
  expect(plan.paused).toBe(false);
  expect(plan.actions).toEqual([
    expect.objectContaining({ type: "release-claim", issue: 21, login: "oryznai-ai", run: 47534509740 }),
    expect.objectContaining({ type: "close-pr", pr: 220, issue: 214 }),
    expect.objectContaining({ type: "mark-conflict", issue: 214, pr: 220 }),
    expect.objectContaining({
      type: "file-red-bug",
      title: "Integration branch milestone/M0-foundations is red",
      labels: ["bug", "ready-for-agent"],
      milestone: 1,
      failed: ["all-checks"],
      issue: null,
    }),
    expect.objectContaining({
      type: "defer",
      issue: 19,
      from: 1,
      to: 2,
      milestone: 2,
      notify: "Anito-Systems-Solution",
    }),
  ]);
  // The lost runner is an infrastructure failure: the stale claim is released without using an attempt.
  expect(plan.actions[0]).toMatchObject({ verdict: "infra", next: "2026-12-05T17:30:00.000Z" });
  expect(plan.actions[4]?.also).toEqual([{ issue: 20, id: 6808579315 }]);
  // The person's own claim on #29 is left alone.
  expect(plan.actions.some((action) => action.issue === 29)).toBe(false);
  expect(event(result.logs, "autopilot.sweep")?.actions).toHaveLength(5);
  expect(event(result.logs, "autopilot.deferred")).toMatchObject({ issue: 19, to: 2, also: [20] });
});

test("M0-15b/AC11 main is merged back into the integration branch", () => {
  // The sync PR's head is a `sync/main-<sha>` branch on its own commit, never `main` itself: autopilot-ticket runs
  // dispatch at main, so their check runs would land on a PR whose head is main's commit and fail its checks.
  const needed = sweep("sweep-sync-needed.json");
  expect(stdoutOf(needed)).toEqual({
    actions: [
      {
        type: "sync-pr",
        from: "main",
        base: "milestone/M0-foundations",
        title: "chore(sync): main into milestone/M0-foundations",
        ahead_by: 3,
        last_synced: null,
        auto_merge: true,
        notify: "Anito-Systems-Solution",
      },
    ],
    paused: false,
  });
  expect(event(needed.logs, "autopilot.sync_opened")).toMatchObject({ base: "milestone/M0-foundations", ahead_by: 3 });
  const open = sweep("sweep-sync-open.json");
  expect(stdoutOf(open)).toEqual({ actions: [], paused: false });
  expect(event(open.logs, "autopilot.sync_opened")).toBeUndefined();
});

test("M0-15b/AC9 the sweep leaves work alone that is already in hand", () => {
  // The same stuck work as sweep-stuck.json, each part already moving or with a person: #21 has an open PR, #22 a
  // pending autopilot-ticket run, #23's run succeeded; PR #220 is a draft, PR #223's Ticket (#19) is with a person;
  // #19 was deferred after its label; the red branch's bug was closed after the failing run.
  const result = sweep("sweep-quiet.json");
  expect(stdoutOf(result)).toEqual({ actions: [], paused: false });
  expect(event(result.logs, "autopilot.sweep")).toMatchObject({ count: 0 });
});

test("M0-15b/AC11 a merged sync PR isn't reopened while main has nothing new", () => {
  // The base still lags main after a squash merge; only commits after the last merged sync's head count. #222 merged
  // later but isn't a sync PR; #210 is an early sync PR opened from main itself.
  const merged = sweep("sweep-sync-merged.json");
  expect(stdoutOf(merged)).toEqual({ actions: [], paused: false });
  expect(event(merged.logs, "autopilot.sync_opened")).toBeUndefined();
});

test("M0-15b/AC11 the next sync counts from the main commit its branch is named for (#273)", () => {
  // #221's head is a commit built by hand on the integration branch, not on main; its branch, sync/main-5a65862, says
  // which main commit it carried.
  const since = sweep("sweep-sync-since.json");
  expect(stdoutOf(since)).toMatchObject({
    actions: [{ type: "sync-pr", ahead_by: 2, last_synced: "5a65862d1f0e3c6b9a7a4f2c8e1b0d9f7c6a5b43" }],
  });
});

test("M0-15b bugs without a milestone are built on bug/ branches in the current milestone", () => {
  const result = autopilot(["names", "--issue", "188", "--from", recording("names-bug-no-milestone.json")]);
  expect(result.status).toBe(0);
  expect(stdoutOf(result)).toEqual({
    integration: "milestone/M0-foundations",
    branch: "bug/188-share-the-json-log-helper-across-project-scripts",
  });
});

test("M0-15b bugs that touch only machinery are built on main; mixed bugs stay on the integration branch (ADR 0030)", () => {
  const machinery = autopilot(["names", "--issue", "188", "--from", recording("names-bug-machinery.json")]);
  expect(stdoutOf(machinery)).toEqual({
    integration: "main",
    branch: "bug/188-share-the-json-log-helper-across-project-scripts",
  });
  expect(event(machinery.logs, "autopilot.names.resolved")).toMatchObject({ issue: 188, machinery: true });
  const mixed = autopilot(["names", "--issue", "189", "--from", recording("names-bug-machinery.json")]);
  expect(stdoutOf(mixed)).toEqual({
    integration: "milestone/M0-foundations",
    branch: "bug/189-startup-lines-name-the-wrong-port",
  });
});

test("M0-15b on main only the App's bug PRs close their bug; attended and Ticket merges are left alone", () => {
  const prFor = (sha: string) =>
    stdoutOf(
      autopilot(["pr-for-commit", "--sha", sha.repeat(40), "--branch", "main", "--from", recording("pulls-main.json")]),
    );
  expect(prFor("1")).toEqual({ issue: 188, pr: 301 });
  expect(prFor("2")).toEqual({ skip: "not-the-autopilot" });
  expect(prFor("3")).toEqual({ skip: "not-a-bug-branch" });
});
