import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

// The context meter (#304, plan #297): a PostToolUse hook that reads the session's latest context from its
// transcript and tells the model to hand off at 110k and again at 140k, once per line crossed.

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "context-meter-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

let replies = 0;
/** One API reply as Claude Code writes it: two content-block lines sharing a message id and its usage. */
const reply = (context: number, extra: Record<string, unknown> = {}) => {
  replies += 1;
  const message = {
    model: "claude-opus-5-5",
    id: `msg_${String(replies)}`,
    role: "assistant",
    usage: {
      input_tokens: 2,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: context - 1002,
      output_tokens: 50,
    },
  };
  const line = (content: unknown) =>
    JSON.stringify({ type: "assistant", sessionId: "s1", ...extra, message: { ...message, content: [content] } });
  return [
    line({ type: "text", text: "working" }),
    line({ type: "tool_use", id: `t${String(replies)}`, name: "Bash", input: {} }),
  ];
};

class Session {
  readonly dir = tempDir();
  readonly transcript = join(this.dir, "session.jsonl");
  readonly lines: string[] = [JSON.stringify({ type: "user", sessionId: "s1", message: { content: "go" } })];

  at(context: number, extra?: Record<string, unknown>) {
    this.lines.push(...reply(context, extra));
    writeFileSync(this.transcript, `${this.lines.join("\n")}\n`);
    return this;
  }

  /** Runs the hook as Claude Code does, and returns the note it added (or null). */
  toolCall(): string | null {
    const payload = { session_id: "s1", transcript_path: this.transcript, hook_event_name: "PostToolUse" };
    const result = spawnSync("node", ["scripts/hooks/context-meter.mjs"], {
      cwd: repoRoot,
      encoding: "utf8",
      input: JSON.stringify(payload),
      env: { ...process.env, CONTEXT_METER_STATE_DIR: join(this.dir, "state") },
    });
    expect(result.status, result.stderr).toBe(0);
    if (!result.stdout.trim()) return null;
    const output = JSON.parse(result.stdout) as {
      hookSpecificOutput: { hookEventName: string; additionalContext: string };
    };
    expect(output.hookSpecificOutput.hookEventName).toBe("PostToolUse");
    return output.hookSpecificOutput.additionalContext;
  }
}

test("at 90k the meter says nothing", () => {
  expect(new Session().at(40_000).at(90_000).toolCall()).toBeNull();
});

test("at 112k it says to finish the step and hand off, once", () => {
  const session = new Session().at(90_000).at(112_000);
  const note = session.toolCall();
  expect(note).toContain("Context meter: 112k of the 150k cap.");
  expect(note).toContain("Finish the step you're on, then hand off");
  expect(note).toContain("docs/agents/sessions.md");

  expect(session.at(118_000).toolCall()).toBeNull();
});

test("at 140k it says to hand off now, and a compaction resets it", () => {
  const session = new Session().at(112_000);
  expect(session.toolCall()).toContain("then hand off");
  expect(session.at(141_500).toolCall()).toContain("Context meter: 141k of the 150k cap. Hand off now");
  expect(session.at(145_000).toolCall()).toBeNull();

  expect(session.at(30_000).toolCall()).toBeNull();
  expect(session.at(111_000).toolCall()).toContain("then hand off");
});

test("a jump straight past 140k gives the hand-off-now note", () => {
  expect(new Session().at(150_000).toolCall()).toContain("Hand off now");
});

test("sub-agent replies and a half-written last line don't move the meter", () => {
  const session = new Session().at(60_000).at(130_000, { isSidechain: true });
  writeFileSync(session.transcript, `${readFileSync(session.transcript, "utf8")}{"type":"assistant","mess`);
  expect(session.toolCall()).toBeNull();
});

test("a bad payload or missing transcript stays silent and never fails the tool call", () => {
  for (const input of ["not json", JSON.stringify({ session_id: "s1", transcript_path: "/nope.jsonl" })]) {
    const result = spawnSync("node", ["scripts/hooks/context-meter.mjs"], { cwd: repoRoot, encoding: "utf8", input });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  }
});

test("the project settings register the meter after every tool call and deny the noisy reads", () => {
  const settings = JSON.parse(readFileSync(join(repoRoot, ".claude/settings.json"), "utf8")) as {
    hooks: { PostToolUse: { hooks: { command: string }[] }[] };
    permissions: { deny: string[] };
  };
  const commands = settings.hooks.PostToolUse.flatMap((entry) => entry.hooks.map((hook) => hook.command));
  expect(commands).toContain('node "$CLAUDE_PROJECT_DIR/scripts/hooks/context-meter.mjs"');
  expect(settings.permissions.deny).toEqual(
    expect.arrayContaining([
      "Read(./pnpm-lock.yaml)",
      "Read(**/.env.*)",
      "Read(**/node_modules/**)",
      "Read(**/dist/**)",
      "Read(**/coverage/**)",
      "Bash(git push --force:*)",
      "Bash(git reset --hard:*)",
    ]),
  );
});
