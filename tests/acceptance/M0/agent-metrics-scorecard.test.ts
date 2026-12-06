import { expect, test } from "vitest";

interface Stage {
  stage: string;
  status: string;
  dollars: number;
  reasons?: { reason: string; dollars: number }[];
}
interface ModelRow {
  model: string;
  runs: number;
  perRun: number;
  failedShare: number | null;
  merged: number;
  perMerged: number | null;
  firstTry: number | null;
  bugs: number;
}
interface Card {
  total: number;
  models: ModelRow[];
  stages: Stage[];
  nextToFix: { stage: string; dollars: number }[];
  history: { week: string; stages: Record<string, string> }[];
}
interface ScorecardModule {
  statusOf: (value: number | null, n: number, rule: { better: string; green: number; amber: number }) => string;
  recordBuckets: (record: object) => Record<string, number>;
  buckets: (records: object[]) => Record<string, number>;
  scorecard: (facts: object, options: { week: string; history?: Card["history"] }) => Card;
  redTwoWeeks: (history: Card["history"]) => string[];
}
// A plain .mjs Project Script: imported by path, typed here.
const SCORECARD = "../../../scripts/agent-metrics/scorecard.mjs";
const { buckets, recordBuckets, redTwoWeeks, scorecard, statusOf } = (await import(SCORECARD)) as ScorecardModule;

// The weekly scorecard (#301, plan #297): status rules, money buckets that add up to the spend, next-to-fix order.

const run = (over: Record<string, unknown> = {}) => ({
  issue: 1,
  total_cost_usd: 2,
  turns: 10,
  start_context: 30_000,
  peak_context: 90_000,
  tokens: { cacheRead: 1_000_000 },
  cost_by_type: { total: 1.5, cacheRead: 0.5 },
  polling: { turns: 2, cost: 0.1 },
  past_context: { "120k": { turns: 0, cost: 0 } },
  tool_calls: { total: 15 },
  subagents: { cost: 0.4, list: [{ models: ["claude-haiku-5-5"], turns: 3, resumed: false }] },
  failed: false,
  ...over,
});

test("status rules: green, amber and red at the edges, both directions, and none without samples", () => {
  const low = { better: "low", green: 3, amber: 5 };
  expect(statusOf(3, 1, low)).toBe("green");
  expect(statusOf(5, 1, low)).toBe("amber");
  expect(statusOf(5.01, 1, low)).toBe("red");
  const high = { better: "high", green: 0.7, amber: 0.5 };
  expect(statusOf(0.7, 4, high)).toBe("green");
  expect(statusOf(0.5, 4, high)).toBe("amber");
  expect(statusOf(0.49, 4, high)).toBe("red");
  expect(statusOf(1, 0, low)).toBe("none");
  expect(statusOf(null, 3, low)).toBe("none");
});

test("each record's buckets add up to its own total, and so do the week's", () => {
  const records = [
    run(),
    run({ failed: true, total_cost_usd: 1.25 }),
    run({ past_context: { "120k": { turns: 3, cost: 0.6 } }, total_cost_usd: 1.2 }), // parsed parts above the total
    run({ total_cost_usd: 3 }), // parsed parts below it: the gap is unattributed
    { kind: "chat", attribution: "unattributed", total_cost_usd: 0.7 },
  ];
  for (const record of records) {
    const parts = Object.values(recordBuckets(record));
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(record.total_cost_usd, 9);
    for (const part of parts) expect(part).toBeGreaterThanOrEqual(0);
  }
  const week = buckets(records);
  const sum = Object.values(week).reduce((a, b) => a + b, 0);
  expect(sum).toBeCloseTo(2 + 1.25 + 1.2 + 3 + 0.7, 1);
  expect(week.failed).toBe(1.25);
  expect(week.unattributed).toBeCloseTo(0.7 + 0.1 + 1.1, 2); // the chat, then the two gaps below the totals
  // 10 turns re-reading a 30k start at $0.5 per 1M cache-read tokens: $0.15 of starting overhead.
  expect(recordBuckets(run()).overhead).toBeCloseTo(0.15, 9);
});

test("next to fix lists only red stages, the most expensive first", () => {
  const card = scorecard(
    {
      runs: [
        run({ failed: true, total_cost_usd: 5, reason: "no workflows permission" }), // Recover red: $5
        run({ issue: 2, peak_context: 200_000, past_context: { "120k": { turns: 4, cost: 0.8 } } }), // Plan red, Build amber (one session past 150k)
      ],
      tickets: [{ issue: 2, by: "autopilot", estimate: 70_000, waitHours: 2 }],
      ci: [{ pr: 9, first: true, conclusion: "success", minutes: 9 }],
      parking: { done: 2, added: 2 },
    },
    { week: "2026-W49" },
  );
  const status = Object.fromEntries(card.stages.map((s) => [s.stage, s.status]));
  expect(status).toMatchObject({ Recover: "red", Plan: "red", Build: "amber", Prove: "green", Learn: "green" });
  expect(card.nextToFix.map((s) => s.stage)).toEqual(["Recover", "Plan", "Outcome"]);
  expect(card.nextToFix[0]?.dollars).toBe(5);
  expect(card.stages.find((s) => s.stage === "Recover")?.reasons ?? []).toEqual([
    { reason: "no workflows permission", dollars: 5 },
  ]);
  expect(card.total).toBe(7);
});

test("a stage red two weeks running is reported once; history keeps one entry per week", () => {
  const first = scorecard({ parking: { done: 0, added: 4 } }, { week: "2026-W48" });
  const again = scorecard({ parking: { done: 0, added: 4 } }, { week: "2026-W48", history: first.history });
  expect(again.history).toHaveLength(1);
  expect(redTwoWeeks(again.history)).toEqual([]);
  const next = scorecard({ parking: { done: 0, added: 5 } }, { week: "2026-W49", history: again.history });
  expect(redTwoWeeks(next.history)).toEqual(["Learn"]);
});

test("a Ticket's estimate is its Context budget's Total row, not the table's first item", async () => {
  const RECORD = "../../../scripts/agent-metrics/record.mjs";
  const { contextEstimate } = (await import(RECORD)) as { contextEstimate: (text: string) => number | null };
  const table =
    "## Context budget\n| Item | ≈ tokens |\n|---|---|\n| Spec | 10k |\n| **Total** | **≈ 55k (≤ 90k)** |\n";
  expect(contextEstimate(table)).toBe(55_000);
  expect(contextEstimate("## Context budget\nAbout 70k.\n")).toBe(70_000);
  expect(contextEstimate("## Why\nNo budget.\n")).toBeNull();
});

test("AE-12 the model panel shows $ per merged Ticket, first-try merges and bugs for each model", () => {
  const sonnet = "claude-sonnet-5-5";
  const opus = "claude-opus-5-5";
  const card = scorecard(
    {
      runs: [
        // Sonnet: #21 merged after a failed first attempt, #23 merged on the first try, #25 never merged.
        run({ issue: 21, model: sonnet, total_cost_usd: 1, failed: true, reason: "checks failed" }),
        run({ issue: 21, model: sonnet, total_cost_usd: 1 }),
        run({ issue: 23, model: sonnet, total_cost_usd: 1 }),
        run({ issue: 25, model: sonnet, total_cost_usd: 1, failed: true, reason: "checks failed" }),
        // Opus: #20 merged on the first try.
        run({ issue: 20, model: opus, total_cost_usd: 3 }),
      ],
      tickets: [
        { issue: 20, by: "autopilot" },
        { issue: 21, by: "autopilot" },
        { issue: 23, by: "autopilot" },
        { issue: 99, by: "chat" },
      ],
      retries: [
        { issue: 21, merged: true },
        { issue: 25, merged: false },
      ],
      bugs: 2,
      bugRefs: [23, 99],
    },
    { week: "2026-W49" },
  );
  expect(card.models).toEqual([
    { model: sonnet, runs: 4, perRun: 1, failedShare: 0.5, merged: 2, perMerged: 2, firstTry: 0.5, bugs: 1 },
    { model: opus, runs: 1, perRun: 3, failedShare: 0, merged: 1, perMerged: 3, firstTry: 1, bugs: 0 },
  ]);
  // A model with no merged Ticket has no $ per merged Ticket and no first-try share, not a zero.
  const none = scorecard({ runs: [run({ model: sonnet, failed: true })] }, { week: "2026-W49" });
  expect(none.models[0]).toMatchObject({ merged: 0, perMerged: null, firstTry: null, bugs: 0 });
});

test("AE-13 Outcome shows autopilot Tickets merged on first try, the plan's guard number", () => {
  const card = scorecard(
    {
      tickets: [
        { issue: 1, by: "autopilot" },
        { issue: 2, by: "autopilot" },
        { issue: 3, by: "autopilot" },
        { issue: 4, by: "chat" },
      ],
      retries: [{ issue: 3, merged: true }],
    },
    { week: "2026-W50" },
  );
  const outcome = card.stages.find((s) => s.stage === "Outcome") as Stage & {
    metrics: { id: string; value: number | null; n: number; status: string }[];
  };
  expect(outcome.metrics.find((m) => m.id === "first-try")).toMatchObject({ value: 0.667, n: 3, status: "amber" });
});
