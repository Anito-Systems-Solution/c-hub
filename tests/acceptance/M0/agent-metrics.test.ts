import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pnpm, repoRoot } from "./repo-fixture.js";

// `pnpm metrics` (#298, plan #297): one metrics record from a Claude Code transcript. The fixture is a scrubbed
// session in Claude Code's own line format, with two sub-agents beside it.

const FIXTURES = join(repoRoot, "tests/fixtures/recorded/agent-metrics");
const SESSION = join(FIXTURES, "session.jsonl");

interface MetricsRecord {
  turns: number;
  models: string[];
  effort: string[];
  context: { start: number; peak: number };
  tokens: Record<string, number>;
  cost: Record<string, number>;
  toolCalls: { total: number; perTurn: Record<string, number>; singleCallShare: number };
  polling: { turns: number; cost: number };
  toolResultTokens: Record<string, number>;
  pastContext: Record<"120k" | "150k", { turns: number; cost: number }>;
  skippedLines: number;
  subagents: {
    count: number;
    resumed: number;
    resumedCost: number;
    cost: number;
    list: { id: string; agentType: string; models: string[]; turns: number; cost: number; resumed: boolean }[];
  };
  total: { cost: number };
}

const metrics = (args: string[]) => {
  const result = pnpm(repoRoot, ["metrics", ...args]);
  expect(result.status, result.stderr).toBe(0);
  return result;
};
const record = (args: string[] = [SESSION]) => JSON.parse(metrics([...args, "--json"]).stdout) as MetricsRecord;

test("a reply written over three transcript lines counts as one turn with its usage once", () => {
  const r = record();

  expect(r.turns).toBe(5);
  expect(r.models).toEqual(["claude-opus-5-5"]);
  expect(r.effort).toEqual(["high"]);
  expect(r.tokens).toEqual({ input: 2, cacheWrite5m: 500, cacheWrite1h: 30000, cacheRead: 479300, output: 690 });
  expect(r.cost).toEqual({
    input: 0.000008,
    cacheWrite5m: 0.0025,
    cacheWrite1h: 0.24,
    cacheRead: 0.09586,
    output: 0.0138,
    total: 0.352168,
  });
  expect(r.context).toEqual({ start: 40002, peak: 152300 });
  expect(r.toolCalls).toEqual({ total: 4, perTurn: { 0: 1, 1: 4, 2: 0, "3+": 0 }, singleCallShare: 0.8 });
  expect(r.skippedLines).toBe(1);
});

test("polling turns, tool-result size by family, and spend past 120k and 150k", () => {
  const r = record();

  expect(r.polling).toEqual({ turns: 2, cost: 0.04276 });
  expect(r.toolResultTokens).toMatchObject({ Read: 200, "bash:gh-issue": 100, mcp: 1 });
  expect(r.pastContext).toEqual({ "120k": { turns: 3, cost: 0.09266 }, "150k": { turns: 2, cost: 0.06566 } });
});

test("sub-agents are priced by their own model, and a resumed one is flagged", () => {
  const r = record();

  expect(r.subagents).toMatchObject({ count: 2, resumed: 1, resumedCost: 0.088071, cost: 0.089071 });
  expect(r.subagents.list).toEqual([
    expect.objectContaining({
      agentType: "Explore",
      models: ["claude-haiku-5-5"],
      turns: 1,
      cost: 0.001,
      resumed: false,
    }),
    expect.objectContaining({
      agentType: "general-purpose",
      models: ["claude-sonnet-5-5"],
      turns: 2,
      cost: 0.088071,
      resumed: true,
    }),
  ]);
  expect(r.total.cost).toBe(0.441239);
});

test("--subagents points at another folder, and the plain summary is one screen", () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-metrics-"));
  try {
    cpSync(SESSION, join(dir, "main.jsonl"));
    expect(record([join(dir, "main.jsonl")]).subagents.count).toBe(0);
    const moved = record([join(dir, "main.jsonl"), "--subagents", join(FIXTURES, "session/subagents")]);
    expect(moved.subagents.count).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const summary = metrics([SESSION]).stdout;
  expect(summary).toContain("turns 5  context start 40002  peak 152300");
  expect(summary).toContain("cost $0.35  (sub-agents $0.09, total $0.44)");
  expect(summary).toContain("sub-agents 2, resumed 1");
});

test("a missing transcript is refused with what to pass instead", () => {
  const result = spawnSync("node", ["scripts/agent-metrics/parse.mjs", "nope.jsonl"], {
    cwd: repoRoot,
    encoding: "utf8",
  });

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("No transcript at nope.jsonl");
});
