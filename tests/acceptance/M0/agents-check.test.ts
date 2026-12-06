import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { jsonLines, repoRoot } from "./repo-fixture.js";

// The agent header gate (#306, plan #297): `pnpm check:agents` fails on any .claude/agents/*.md header Claude Code
// can't load, or one that doesn't pin a full model ID, and passes on the real files.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A copy of the real agents folder, with `file` replaced by `text` when given. */
function agentsCopy(file?: string, text?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-agents-"));
  dirs.push(dir);
  cpSync(join(repoRoot, ".claude/agents"), dir, { recursive: true });
  if (file !== undefined && text !== undefined) writeFileSync(join(dir, file), text);
  return dir;
}

function checkAgents(dir: string) {
  const result = spawnSync("node", ["scripts/check-agents.mjs", "--dir", dir, "--format=json"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const lines = jsonLines(result.stdout);
  return { status: result.status, reasons: lines.filter((line) => line.event === "agents.violation") };
}

const real = (file: string): string => readFileSync(join(repoRoot, ".claude/agents", file), "utf8");

test("AE-09/AC1 the real agent files pass, and each new agent pins its role's model and tools", () => {
  expect(checkAgents(join(repoRoot, ".claude/agents"))).toEqual({ status: 0, reasons: [] });
  const header = (file: string) => /^---\n([\s\S]*?)\n---\n/.exec(real(file))?.[1] ?? "";
  expect(header("explorer.md")).toMatch(/^model: claude-haiku-/m);
  expect(header("clerk.md")).toMatch(/^model: claude-sonnet-/m);
  expect(header("checker.md")).toMatch(/^model: claude-sonnet-/m);
  expect(header("reviewer.md")).toMatch(/^model: claude-opus-/m);
  expect(header("reviewer.md")).not.toMatch(/^tools:.*\b(Edit|Write|MultiEdit|NotebookEdit)\b/m);
  expect(header("checker.md")).not.toMatch(/^tools:.*\b(Edit|Write)\b/m);
  for (const file of ["explorer.md", "clerk.md", "checker.md", "reviewer.md"]) {
    expect(header(file), file).toMatch(/^description: Use to /m);
    for (const section of ["## Does", "## Doesn't do", "## Output"]) expect(real(file), file).toContain(section);
  }
});

test.each([
  ["no closing fence", (text: string) => text.replace(/\n---\n/, "\n"), /no frontmatter/],
  ["invalid YAML", (text: string) => text.replace("name: clerk", "name: [clerk"), /not valid YAML/],
  ["an alias model", (text: string) => text.replace(/^model: .*$/m, "model: sonnet"), /full model ID/],
  ["no model", (text: string) => text.replace(/^model: .*\n/m, ""), /full model ID/],
  ["a misspelt tool", (text: string) => text.replace("tools: Read,", "tools: Reed,"), /unknown tool "Reed"/],
  ["a name that isn't the file's", (text: string) => text.replace("name: clerk", "name: clark"), /doesn't match/],
  ["no description", (text: string) => text.replace(/^description: .*\n/m, ""), /description is missing/],
  ["a misspelt field", (text: string) => text.replace("tools:", "tool:"), /unknown field "tool"/],
  ["a missing skill", (text: string) => text.replace("color:", "skills:\n  - nope\ncolor:"), /unknown skill "nope"/],
])("AE-09/AC2 a planted header with %s fails the check", (_name, plant, reason) => {
  const result = checkAgents(agentsCopy("clerk.md", plant(real("clerk.md"))));
  expect(result.status).toBe(1);
  expect(result.reasons.map((line) => line.reason)).toContainEqual(expect.stringMatching(reason));
  expect(result.reasons.every((line) => line.code === "CHUB_E_AGENT_HEADER")).toBe(true);
});

test("AE-09/AC2 a folder with no agent files fails, and agents in a subfolder are checked", () => {
  const empty = mkdtempSync(join(tmpdir(), "chub-agents-empty-"));
  dirs.push(empty);
  expect(checkAgents(empty).reasons.map((line) => line.reason)).toEqual(["no agent files found"]);
  const nested = agentsCopy();
  mkdirSync(join(nested, "sub"));
  writeFileSync(join(nested, "sub/clerk.md"), real("clerk.md").replace(/^model: .*$/m, "model: sonnet"));
  expect(checkAgents(nested)).toMatchObject({ status: 1, reasons: [{ path: join(nested, "sub/clerk.md") }] });
});

test("AE-09/AC1 CRLF line endings and Bash(...) specifiers with commas are accepted", () => {
  const text = real("checker.md").replace("tools: Read, Grep, Glob, Bash", "tools: Read, Bash(git diff, git log)");
  expect(checkAgents(agentsCopy("checker.md", text.replace(/\n/g, "\r\n")))).toEqual({ status: 0, reasons: [] });
});
