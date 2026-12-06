import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

// A chat session's metrics record on its issue (#300, plan #297): `<!-- agent-metrics {json} -->` plus a 3-line
// summary, posted by scripts/agent-metrics/post.mjs and by close-ticket.sh, and read back by `parseComment`.

const FIXTURES = join(repoRoot, "tests/fixtures/recorded/agent-metrics");
const SESSION = join(FIXTURES, "session.jsonl");
// Never this machine's own session: every run names its transcript, or has none.
const CLEAN_ENV = { ...process.env, CLAUDE_CODE_SESSION_ID: "", AGENT_METRICS_TRANSCRIPT: "" };

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-metrics-post-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface RunOptions {
  env?: Record<string, string>;
  input?: string;
}
const run = (command: string, args: string[], { env = {}, input }: RunOptions = {}) => {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8", env: { ...CLEAN_ENV, ...env }, input });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};
const post = (args: string[], env: Record<string, string> = {}) =>
  run("node", ["scripts/agent-metrics/post.mjs", ...args], { env });
const parseBack = (body: string) => {
  const script =
    "import { parseComment } from './scripts/agent-metrics/post.mjs';" +
    "let s = ''; for await (const c of process.stdin) s += c; console.log(JSON.stringify(parseComment(s)));";
  const result = run("node", ["--input-type=module", "-e", script], { input: body });
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Record<string, unknown> | null;
};

test("the posted comment round-trips: post, then parse back the same record", () => {
  const comment = post(["--issue", "300", "--step", "close", "--transcript", SESSION, "--print"]);
  expect(comment.status, comment.stderr).toBe(0);

  const lines = comment.stdout.trim().split("\n");
  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatch(/^<!-- agent-metrics \{.*\} -->$/);
  expect(lines[1]).toBe("**Session metrics** (close): $0.44 over 5 turns, claude-opus-5-5.");
  expect(lines[2]).toContain("Context 40k at start, 152k at peak, 0 compactions");
  expect(lines[3]).toContain("Sub-agents 2 ($0.09, 1 resumed)");

  const record = parseBack(comment.stdout);
  expect(record).toMatchObject({
    kind: "chat",
    issue: 300,
    attribution: "issue",
    step: "close",
    total_cost_usd: 0.441239,
    start_context: 40002,
    peak_context: 152300,
    turns: 5,
    polling: { turns: 2, cost: 0.04276 },
    subagents: { count: 2, resumed: 1 },
  });
  // The unattributed form is the same record, so the comment carries exactly what the parser measured.
  const local = JSON.parse(post(["--transcript", SESSION]).stdout) as Record<string, unknown>;
  expect({ ...local, issue: 300, attribution: "issue", step: "close" }).toEqual(record);
});

test("a string holding --> cannot end the hidden comment early", () => {
  const script =
    "import { commentBody } from './scripts/agent-metrics/post.mjs';" +
    "const r = { kind: 'chat', step: 'a --> b', total_cost_usd: 1, turns: 1, models: ['m'], start_context: 0," +
    " peak_context: 0, compactions: 0, past_context: { '120k': { cost: 0 } }, subagents: { count: 0, cost: 0, resumed: 0 }," +
    " polling: { turns: 0, cost: 0 } };" +
    "process.stdout.write(commentBody(r));";
  const body = run("node", ["--input-type=module", "-e", script]).stdout;

  const [hidden = ""] = body.split("\n");
  expect(hidden.split("-->")).toHaveLength(2);
  expect(parseBack(body)).toMatchObject({ step: "a --> b" });
  expect(parseBack("no record here")).toBeNull();
});

test("with no issue the record is printed locally and marked unattributed", () => {
  const result = post(["--transcript", SESSION]);

  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ kind: "chat", issue: null, attribution: "unattributed" });
});

test("this session's own transcript is found by its session id, with its sub-agents", () => {
  const config = tempDir();
  const project = join(config, "projects", "-some-worktree");
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "abc-123.jsonl"), readFileSync(SESSION));
  symlinkSync(join(FIXTURES, "session"), join(project, "abc-123"));

  const result = post([], { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_SESSION_ID: "abc-123" });

  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ turns: 5, subagents: { count: 2 } });
});

test("no transcript posts nothing and still exits 0, so a close never fails over metrics (sad path)", () => {
  const result = post(["--issue", "300"], { CLAUDE_CONFIG_DIR: tempDir(), CLAUDE_CODE_SESSION_ID: "missing" });

  expect(result).toMatchObject({ status: 0, stdout: "" });
  expect(result.stderr).toContain("no session transcript found");
});

test("close-ticket posts the chat session's metrics after closing; the autopilot's close does not", () => {
  const recordingFile = join(repoRoot, "tests/fixtures/recorded/github/autopilot/close-ticket-green.json");
  const recording = JSON.parse(readFileSync(recordingFile, "utf8")) as Record<string, unknown>;
  const runsKey = Object.keys(recording).find((key) => key.startsWith("run list")) ?? "";
  const runs = recording[runsKey] as { status: string }[];
  // An attended close: no autopilot run still in progress on the commit.
  recording[runsKey] = runs.filter((r) => r.status === "completed");
  const dir = tempDir();
  writeFileSync(join(dir, "recording.json"), JSON.stringify(recording));
  writeFileSync(join(dir, "summary.md"), "Built the thing.\n");
  const close = (env: Record<string, string>) =>
    run(
      "bash",
      ["scripts/close-ticket.sh", "41", "e332dfe58e0a776088ebcc734b2fc2fff34f3872", join(dir, "summary.md")],
      {
        env: { GH_RECORDING: join(dir, "recording.json"), AGENT_METRICS_TRANSCRIPT: SESSION, ...env },
      },
    );

  expect(close({})).toMatchObject({ status: 0, stdout: "Closed #41.\nPosted the session's metrics on #41.\n" });
  expect(close({ CLOSE_TICKET_IGNORE_RUN_ID: "47529300001" })).toMatchObject({ status: 0, stdout: "Closed #41.\n" });
});

test('close-ticket\'s completion comment always carries a "Decided without asking" line (#307)', () => {
  const recordingFile = join(repoRoot, "tests/fixtures/recorded/github/autopilot/close-ticket-green.json");
  const recording = JSON.parse(readFileSync(recordingFile, "utf8")) as Record<string, unknown>;
  const runsKey = Object.keys(recording).find((key) => key.startsWith("run list")) ?? "";
  recording[runsKey] = (recording[runsKey] as { status: string }[]).filter((r) => r.status === "completed");
  const dir = tempDir();
  writeFileSync(join(dir, "recording.json"), JSON.stringify(recording));
  const completionBody = (summary: string) => {
    writeFileSync(join(dir, "summary.md"), summary);
    const log = join(mkdtempSync(join(dir, "calls-")), "calls.jsonl");
    const result = run(
      "bash",
      ["scripts/close-ticket.sh", "41", "e332dfe58e0a776088ebcc734b2fc2fff34f3872", join(dir, "summary.md")],
      { env: { GH_RECORDING: join(dir, "recording.json"), GH_RECORDING_LOG: log, CLOSE_TICKET_IGNORE_RUN_ID: "1" } },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);
    const comment = calls.find((args) => args[0] === "issue" && args[1] === "comment") ?? [];
    return comment[comment.indexOf("--body") + 1] ?? "";
  };

  const listed = completionBody("Built the thing.\n\nDecided without asking: the order of the two scripts.\n");
  expect(listed.match(/Decided without asking:/g)).toHaveLength(1);
  expect(listed).toContain("Decided without asking: the order of the two scripts.");

  expect(completionBody("Built the thing.\n")).toContain("Decided without asking: none listed.");
});
