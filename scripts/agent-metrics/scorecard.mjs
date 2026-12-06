// The weekly scorecard (#301, plan #297): a pure function from one week's collected facts to stages, money buckets
// and the next-to-fix list. report.mjs collects the facts from GitHub; map-render-scorecard.mjs draws the result.
//
// Facts (all for one window, from report.mjs):
//   runs     autopilot cost.json records, each plus { failed, reason }: failed when an attempt marker names the run
//   chats    chat records from `<!-- agent-metrics -->` comments (post.mjs)
//   tickets  merged Tickets: { issue, by: "autopilot" | "chat" | "other", estimate, waitHours }
//   retries  Tickets with a failed autopilot attempt in the window: { issue, merged }
//   ci       PR check runs of required.yml: { pr, first, conclusion, minutes }
//   stops    { cap, infra }: dispatcher cap stops and infrastructure failures
//   bugs     `bug` issues opened within 14 days of a merge
//   bugRefs  the issue numbers those bugs name (`#n` in their body), for the model panel
//   parking  { done, added }: #268 items ticked and items added
//
// Every metric (scorecard-stages.mjs) has a target and a status rule: green, amber, red, or "none" without samples.
// A stage takes its worst metric's status. Money: each record's cost is split into buckets with no overlap, so the
// buckets add up to the total spend. Next to fix: red stages, the ones owning the most money first.
import { mainCost, METRICS, ratio, STAGES, subCost, sum, totalCost } from "./scorecard-stages.mjs";

const cents = (n) => Math.round(n * 100) / 100;

/** A status from a value: `better: "low"` means lower is better. No samples, or no value, is "none". */
export function statusOf(value, n, { better, green, amber }) {
  if (!n || value === null || value === undefined) return "none";
  const flip = better === "low" ? 1 : -1;
  if (flip * value <= flip * green) return "green";
  return flip * value <= flip * amber ? "amber" : "red";
}

const RANK = { red: 3, amber: 2, green: 1, none: 0 };
const worst = (statuses) => statuses.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "none");

export const BUCKETS = [
  { id: "useful", label: "Useful building" },
  { id: "failed", label: "Failed runs" },
  { id: "polling", label: "Polling" },
  { id: "subagents", label: "Sub-agents" },
  { id: "overhead", label: "Starting overhead" },
  { id: "past120k", label: "Work past 120k" },
  { id: "unattributed", label: "Unattributed" },
];
const emptyBuckets = () => Object.fromEntries(BUCKETS.map((b) => [b.id, 0]));

/** The cost of re-reading the starting context on every turn, at the record's own cache-read rate. */
const overheadCost = (r) =>
  (r.turns ?? 0) * (r.start_context ?? 0) * (ratio(r.cost_by_type?.cacheRead ?? 0, r.tokens?.cacheRead ?? 0) ?? 0);

/**
 * One record's money in the buckets, adding up to its `total_cost_usd`. A failed autopilot run is all "failed", a
 * chat session tied to no issue all "unattributed". Otherwise: sub-agents, then polling turns, then turns past 120k,
 * then starting overhead, each taken from what's left of the main thread; the rest is useful building. Parsed parts
 * above the record's own total are scaled down to it; a shortfall is "unattributed".
 */
export function recordBuckets(record) {
  const whole = totalCost(record);
  if (record.failed) return { ...emptyBuckets(), failed: whole };
  if (record.attribution === "unattributed") return { ...emptyBuckets(), unattributed: whole };
  const parsed = mainCost(record) + subCost(record);
  const scale = parsed > whole && parsed > 0 ? whole / parsed : 1;
  let left = mainCost(record) * scale;
  const take = (amount) => {
    const taken = Math.max(0, Math.min(amount * scale, left));
    left -= taken;
    return taken;
  };
  const polling = take(record.polling?.cost ?? 0);
  const past120k = take(record.past_context?.["120k"]?.cost ?? 0);
  const overhead = take(overheadCost(record));
  const unattributed = Math.max(0, whole - parsed * scale);
  return {
    ...emptyBuckets(),
    subagents: subCost(record) * scale,
    polling,
    past120k,
    overhead,
    unattributed,
    useful: left,
  };
}

/** The week's buckets, in dollars to the cent. */
export function buckets(records) {
  const totals = emptyBuckets();
  for (const record of records)
    for (const [id, dollars] of Object.entries(recordBuckets(record))) totals[id] += dollars;
  return Object.fromEntries(Object.entries(totals).map(([id, dollars]) => [id, cents(dollars)]));
}

/** Which buckets each stage owns, for ordering the next-to-fix list. Stages owning none sort last. */
const STAGE_MONEY = {
  Plan: ["past120k"],
  Build: ["polling", "overhead"],
  Delegate: ["subagents"],
  Recover: ["failed"],
};

function measured(facts) {
  return METRICS.map(({ measure, rule, ...row }) => {
    const [value, n] = measure(facts);
    const rounded = value === null ? null : Math.round(value * 1000) / 1000;
    return { ...row, value: rounded, n, status: statusOf(value, n, rule) };
  });
}

/** Failed-run dollars by reason, most expensive first. */
function failedReasons(runs) {
  const by = new Map();
  for (const run of runs.filter((r) => r.failed))
    by.set(run.reason ?? "unknown", (by.get(run.reason ?? "unknown") ?? 0) + totalCost(run));
  return [...by]
    .map(([reason, dollars]) => ({ reason, dollars: cents(dollars) }))
    .sort((a, b) => b.dollars - a.dollars);
}

/**
 * Autopilot builds by model, for the model-test panel (AE-12, #309): what each costs per build and per merged Ticket,
 * how many of its merged Tickets needed no retry, and how many bugs name a Ticket it built. The switch rule: Sonnet
 * builds only if at least 30% cheaper per merged Ticket, within 10 points on first try, and not higher on bugs.
 */
function byModel({ runs, tickets, retries, bugRefs = [] }) {
  const models = [...new Set(runs.map((r) => r.model ?? "unknown"))];
  const retried = new Set(retries.map((r) => r.issue));
  return models.map((model) => {
    const own = runs.filter((r) => (r.model ?? "unknown") === model);
    const built = new Set(own.map((r) => r.issue));
    const merged = tickets.filter((t) => t.by === "autopilot" && built.has(t.issue));
    const spend = sum(own.map(totalCost));
    const perMerged = ratio(spend, merged.length);
    return {
      model,
      runs: own.length,
      perRun: cents(spend / own.length),
      failedShare: ratio(own.filter((r) => r.failed).length, own.length),
      merged: merged.length,
      perMerged: perMerged === null ? null : cents(perMerged),
      firstTry: ratio(merged.filter((t) => !retried.has(t.issue)).length, merged.length),
      bugs: bugRefs.filter((issue) => built.has(issue)).length,
    };
  });
}

const DEFAULTS = { runs: [], chats: [], tickets: [], retries: [], ci: [], stops: { cap: 0, infra: 0 }, bugs: 0 };

/** The scorecard for one week. `history` is earlier weeks' { week, stages: { name: status } }, oldest first. */
export function scorecard(input, { week, history = [] } = {}) {
  const facts = { ...DEFAULTS, parking: { done: 0, added: 0 }, ...input };
  const money = buckets([...facts.runs, ...facts.chats]);
  const metrics = measured(facts);
  const stages = STAGES.map(([stage, question]) => {
    const own = metrics.filter((m) => m.stage === stage);
    const dollars = cents(sum((STAGE_MONEY[stage] ?? []).map((id) => money[id])));
    const reasons = stage === "Recover" ? { reasons: failedReasons(facts.runs) } : {};
    return { stage, question, status: worst(own.map((m) => m.status)), dollars, metrics: own, ...reasons };
  });
  const nextToFix = stages
    .filter((s) => s.status === "red")
    .sort((a, b) => b.dollars - a.dollars)
    .map(({ stage, dollars }) => ({ stage, dollars }));
  const thisWeek = { week, stages: Object.fromEntries(stages.map((s) => [s.stage, s.status])) };
  const total = cents(sum([...facts.runs, ...facts.chats].map(totalCost)));
  const kept = [...history.filter((h) => h.week !== week), thisWeek].slice(-12);
  return {
    week,
    from: facts.from ?? null,
    to: facts.to ?? null,
    total,
    buckets: money,
    models: byModel(facts),
    stages,
    nextToFix,
    history: kept,
  };
}

/** Stages red this week and the week before: each gets one #268 line. */
export function redTwoWeeks(history) {
  const [before, last] = history.slice(-2);
  if (!before || !last) return [];
  return Object.keys(last.stages).filter((s) => last.stages[s] === "red" && before.stages[s] === "red");
}
