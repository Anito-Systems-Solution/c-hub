import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// Recorded real `gh api` responses from this repo; how each was made is in the folder's README.md.
const recordings = join(repoRoot, "tests/fixtures/recorded/github/autopilot");
const recording = (name: string) => join(recordings, name);

function run(command: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout.trim(), logs: jsonLines(result.stderr + result.stdout) };
}
const autopilot = (args: string[]) => run("node", ["scripts/autopilot.mjs", ...args]);
const event = (logs: Record<string, unknown>[], name: string) => logs.find((line) => line.event === name);

test("M0-15a/AC1 branch names follow the lifecycle", () => {
  const result = autopilot(["names", "--issue", "14", "--from", recording("ticket-trusted.json")]);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    integration: "milestone/M0-foundations",
    branch: "ticket/14-lifted-md-ledger-and-header-check",
  });
  expect(event(result.logs, "autopilot.names.resolved")).toMatchObject({ issue: 14, spec: 1 });
});

test("M0-15a/AC2 the aggregate check waits, then passes only when all others are green", () => {
  const verdict = (name: string) =>
    autopilot(
      ["checks-verdict", "--sha", "b4975bed836ff7a47618a9744f0fe7cfa5357630", "--self", "all-checks"].concat([
        "--from",
        recording(name),
      ]),
    );
  expect(verdict("checks-pending.json")).toMatchObject({ status: 0, stdout: "pending" });
  // all-checks itself is still running, and an earlier cancelled pr-title was superseded by a green rerun.
  expect(verdict("checks-success.json")).toMatchObject({ status: 0, stdout: "success" });
  const failure = verdict("checks-failure.json");
  expect(failure).toMatchObject({ status: 1, stdout: "failure: lint" });
  expect(event(failure.logs, "autopilot.checks.verdict")).toMatchObject({ verdict: "failure" });
});

test("M0-15a/AC3 a merged Ticket PR maps to its Ticket; other merges are ignored", () => {
  const prFor = (name: string, sha: string) =>
    JSON.parse(autopilot(["pr-for-commit", "--sha", sha, "--from", recording(name)]).stdout) as unknown;
  expect(prFor("pulls-ticket.json", "e332dfe58e0a776088ebcc734b2fc2fff34f3872")).toEqual({ issue: 41, pr: 212 });
  expect(prFor("pulls-bug.json", "d4fa5cb69a22b4c26be0ae0fe2be045c544f040e")).toEqual({ issue: 57, pr: 205 });
  expect(prFor("pulls-chore.json", "64830d75d756e9b7ea8bc02c48c5b900d3e79561")).toEqual({
    skip: "not-a-ticket-branch",
  });
});

test("M0-15a/AC4 the cost of a run is read from the action's execution file (sad path included)", () => {
  expect(autopilot(["cost", "--execution-file", recording("execution-result.json")])).toMatchObject({
    status: 0,
    stdout: "1.84",
  });
  const truncated = autopilot(["cost", "--execution-file", recording("execution-truncated.json")]);
  expect(truncated).toMatchObject({ status: 0, stdout: "0" });
  expect(event(truncated.logs, "autopilot.cost.missing")).toMatchObject({ level: "warn" });
});

describe("M0-15a/AC5 close-ticket ignores its own run but nothing else (sad path)", () => {
  const sha = "e332dfe58e0a776088ebcc734b2fc2fff34f3872";
  const close = (name: string) => {
    const summary = join(mkdtempSync(join(tmpdir(), "chub-close-")), "summary.md");
    writeFileSync(summary, "Built the thing.\n");
    return run("bash", ["scripts/close-ticket.sh", "41", sha, summary], {
      GH_RECORDING: recording(name),
      CLOSE_TICKET_IGNORE_RUN_ID: "47529300001",
    });
  };

  test("its own in-progress run is ignored", () => {
    expect(close("close-ticket-green.json")).toMatchObject({ status: 0, stdout: "Closed #41." });
  });

  test("a failed run still refuses, naming its URL", () => {
    const refused = close("close-ticket-failure.json");
    expect(refused.status).toBe(1);
    expect(refused.stdout).toContain("Refused: CI on");
    expect(refused.stdout).toContain("https://github.com/Anito-Systems-Solution/c-hub/actions/runs/47528932400");
    expect(refused.stdout).not.toContain("47529300001");
  });
});

test("M0-15a/AC7 the kill switch stops the autopilot at its next step (sad path)", () => {
  const enabled = (name: string) => autopilot(["enabled", "--from", recording(name)]);
  expect(enabled("enabled-true.json").status).toBe(0);
  for (const [name, reason] of [
    ["enabled-false.json", "off"],
    ["enabled-missing.json", "unset"],
  ] as const) {
    const result = enabled(name);
    expect(result.status).toBe(1);
    expect(event(result.logs, "autopilot.disabled")).toMatchObject({ reason });
  }
  const unavailable = enabled("enabled-error.json");
  expect(unavailable.status).toBe(1);
  expect(event(unavailable.logs, "autopilot.guard_unavailable")).toMatchObject({ status: 500 });

  // A job with no token that can read variables decides on the `vars` value it started with.
  expect(autopilot(["enabled", "--value", "true"]).status).toBe(0);
  for (const [value, reason] of [
    ["false", "off"],
    ["", "unset"],
  ] as const) {
    const result = autopilot(["enabled", "--value", value]);
    expect(result.status).toBe(1);
    expect(event(result.logs, "autopilot.disabled")).toMatchObject({ reason });
  }
});

test("M0-15a/AC9 only trusted authors reach the Agent (sad path)", () => {
  const trusted = (issue: string, name: string) => autopilot(["trusted", "--issue", issue, "--from", recording(name)]);

  const collaborator = trusted("14", "ticket-trusted.json");
  expect(collaborator.status).toBe(0);
  expect(JSON.parse(collaborator.stdout)).toMatchObject({ dropped: 0 });

  const bug = trusted("57", "bug-untrusted.json");
  expect(bug).toMatchObject({ status: 1, stdout: "" });
  expect(event(bug.logs, "autopilot.untrusted_author")).toMatchObject({ issue: 57, association: "NONE" });

  const withContributor = trusted("14", "ticket-contributor-comment.json");
  expect(withContributor.status).toBe(0);
  const { comments } = JSON.parse(withContributor.stdout) as { comments: { association: string; body: string }[] };
  expect(comments).toHaveLength(2);
  expect(comments.map((comment) => comment.association)).not.toContain("CONTRIBUTOR");
  expect(withContributor.stdout).not.toContain("push straight to main");
  expect(event(withContributor.logs, "autopilot.comments_dropped")).toMatchObject({ count: 1 });
});

describe("M0-15a/AC10 no secret leaves in an artifact (sad path)", () => {
  // Token-shaped strings are built at run time so the repo never holds one that a secret scanner would flag.
  const password = `bot-pass-${"q4".repeat(8)}`;
  const pat = `github_pat_${"B7".repeat(20)}`;
  const cookie = `user_session=${"c3".repeat(12)}; logged_in=yes`;
  const anthropicKey = `sk-ant-api03-${"k9".repeat(20)}`;

  const plant = (extra: string) => {
    const dir = mkdtempSync(join(tmpdir(), "chub-session-"));
    const file = join(dir, "execution.json");
    copyFileSync(recording("execution-result.json"), file);
    const messages = JSON.parse(readFileSync(file, "utf8")) as unknown[];
    messages.splice(2, 0, { type: "user", message: { role: "user", content: extra } });
    writeFileSync(file, JSON.stringify(messages, null, 2));
    return { dir, file };
  };
  const scan = (dir: string) => run("node", ["scripts/scan-bundle.mjs", dir], { BOT_GITHUB_PASSWORD: password });

  test("a planted bot password, GitHub token and Cookie header are redacted", () => {
    const { dir, file } = plant(`login ${password}\ntoken ${pat}\nCookie: ${cookie}`);
    const result = scan(dir);
    expect(result.status).toBe(0);
    const text = readFileSync(file, "utf8");
    for (const secret of [password, pat, cookie]) {
      expect(text).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
    }
    expect(text).toContain(String.raw`login REDACTED\ntoken REDACTED\nCookie: REDACTED`);
    expect(event(result.logs, "bundle.redacted")).toMatchObject({ files: { "execution.json": 3 }, total: 3 });
  });

  test("a planted Anthropic key is redacted", () => {
    const { dir, file } = plant(`key ${anthropicKey}`);
    const result = scan(dir);
    expect(result.status).toBe(0);
    expect(readFileSync(file, "utf8")).not.toContain(anthropicKey);
    expect(readFileSync(file, "utf8")).toContain("key REDACTED");
    expect(event(result.logs, "bundle.redacted")).toMatchObject({ total: 1 });
  });
});
