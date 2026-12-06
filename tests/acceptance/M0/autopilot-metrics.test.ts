import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

// The autopilot's metrics record and context_overrun Signal (#299, plan #297, ADR 0028). The fixtures are scrubbed
// claude-code-action execution files: one main session with an Explore sub-agent inline, peaking at 160k or 90k.

const FIXTURES = join(repoRoot, "tests/fixtures/recorded/agent-metrics");
const OVERRUN = join(FIXTURES, "execution-overrun.json");
const UNDER = join(FIXTURES, "execution-under.json");
const RUN_URL = "https://github.com/o/r/actions/runs/7";
const TICKET =
  "# #42 A Ticket\n\n## What to build\nA thing, about 9k lines.\n\n## Context budget\nAbout 70k.\n\n## Notes\nNone.\n";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-metrics-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const run = (script: string, args: string[]) => {
  const result = spawnSync("node", [`scripts/agent-metrics/${script}.mjs`, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
};
const record = (execution: string, extra: string[] = []) =>
  JSON.parse(
    run("record", [
      "record",
      "--execution-file",
      execution,
      "--issue",
      "42",
      "--run",
      "7",
      "--effort",
      "high",
      ...extra,
    ]),
  ) as Record<string, unknown>;

const overrun = (execution: string, ticket = TICKET) => {
  const dir = tempDir();
  writeFileSync(join(dir, "cost.json"), JSON.stringify(record(execution)));
  writeFileSync(join(dir, "ticket.md"), ticket);
  return run("record", [
    "overrun",
    "--record",
    join(dir, "cost.json"),
    "--ticket",
    join(dir, "ticket.md"),
    "--run-url",
    RUN_URL,
  ]);
};

test("the record keeps the old cost.json fields and adds the run's metrics", () => {
  const r = record(OVERRUN, ["--outcome", "success"]);

  expect(r).toMatchObject({ issue: 42, run_id: "7", effort: "high", total_cost_usd: 1.25, outcome: "success" });
  expect(r).toMatchObject({ model: "claude-opus-5-5", start_context: 30000, peak_context: 160000, turns: 3 });
  expect(r).toMatchObject({ compactions: 0, polling: { turns: 1 }, tokens: { output: 600 } });
  expect(r.cost_by_type).toHaveProperty("total");
  expect(r.subagents).toMatchObject({ count: 1, list: [{ agentType: "Explore", models: ["claude-haiku-5-5"] }] });
});

test("AE-12 the record names the model the build was started with, for the model test", () => {
  expect(record(OVERRUN, ["--model", "claude-sonnet-5-5"])).toMatchObject({ model: "claude-sonnet-5-5" });
  // Without the flag, the transcript's first model.
  expect(record(OVERRUN)).toMatchObject({ model: "claude-opus-5-5" });
});

test("a run past 150k gets the context_overrun comment with peak, estimate and run link", () => {
  expect(overrun(OVERRUN)).toBe(
    [
      "<!-- autopilot:context_overrun -->",
      "Autopilot run on #42 went past the 150k context cap (ADR 0028).",
      "",
      "Peak: 160000 tokens (2.3× the estimate)",
      "Estimate: 70000 tokens",
      "Compactions: 0",
      `Run: ${RUN_URL}`,
      "",
    ].join("\n"),
  );
});

test("a run under 150k posts nothing, unless it compacted", () => {
  expect(overrun(UNDER)).toBe("");

  const compacted = join(tempDir(), "compacted.json");
  const messages = JSON.parse(readFileSync(UNDER, "utf8")) as unknown[];
  messages.splice(2, 0, { type: "system", subtype: "compact_boundary" });
  writeFileSync(compacted, JSON.stringify(messages));
  const body = overrun(compacted, "# #42 No budget\n");
  expect(body).toContain("Peak: 90000 tokens\n");
  expect(body).toContain("Estimate: none (the Ticket has no ## Context budget)");
  expect(body).toContain("Compactions: 1");
});

test("an unreadable execution file still records the old fields, with cost 0", () => {
  const truncated = join(tempDir(), "truncated.json");
  writeFileSync(truncated, '[{"type":"system"');

  const r = record(truncated);
  expect(r).toMatchObject({ issue: 42, run_id: "7", total_cost_usd: 0 });
  expect(r.metrics_error).toContain("is not JSON");
});

test("backfill joins each run's old cost.json with its transcript's metrics", () => {
  const dir = tempDir();
  mkdirSync(join(dir, "session-42@100"));
  cpSync(OVERRUN, join(dir, "session-42@100", "claude-execution-output.json"));
  for (const [runId, cost] of [
    ["100", { issue: 42, run_id: "100", effort: "high", total_cost_usd: 1.25 }],
    ["99", { issue: 41, run_id: "99", step: "retro", effort: "medium", total_cost_usd: 0.4 }],
  ] as const) {
    mkdirSync(join(dir, `autopilot-cost@${runId}`));
    writeFileSync(join(dir, `autopilot-cost@${runId}`, "cost.json"), JSON.stringify(cost));
  }

  const lines = run("backfill", ["--from", dir])
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({ run_id: "99", step: "retro", total_cost_usd: 0.4, backfilled: true });
  expect(lines[1]).toMatchObject({ run_id: "100", issue: 42, effort: "high", peak_context: 160000, backfilled: true });
});
