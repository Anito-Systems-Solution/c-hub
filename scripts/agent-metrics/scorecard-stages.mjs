// The scorecard's stages and metrics (#301, plan #297): one row per metric, with its target and status rule.
// `measure` takes the week's facts (see scorecard.mjs) and returns [value, n]: the number and how many samples it
// rests on. A rule's `better` says which way is good; `green` and `amber` are the inclusive limits.

export const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
export const sum = (values) => values.reduce((total, v) => total + v, 0);
export const ratio = (part, whole) => (whole > 0 ? part / whole : null);

export const mainCost = (r) => r.cost_by_type?.total ?? 0;
export const subCost = (r) => r.subagents?.cost ?? 0;
export const totalCost = (r) => r.total_cost_usd ?? mainCost(r) + subCost(r);

const records = (f) => [...f.runs, ...f.chats];
const subagents = (f) => records(f).flatMap((r) => r.subagents?.list ?? []);
const count = (list, test) => [list.filter(test).length, list.length];
const share = (list, test) => [ratio(list.filter(test).length, list.length), list.length];
const low = (green, amber) => ({ better: "low", green, amber });
const high = (green, amber) => ({ better: "high", green, amber });

function peakRatios(f) {
  const peaks = (issue) =>
    records(f)
      .filter((r) => r.issue === issue)
      .map((r) => r.peak_context ?? 0);
  const ratios = f.tickets.filter((t) => t.estimate && peaks(t.issue).length);
  return ratios.map((t) => Math.max(...peaks(t.issue)) / t.estimate);
}

/** $ per merged Ticket built by `by`: that kind's spend over its merged Tickets. */
function perTicket(f, by) {
  const merged = f.tickets.filter((t) => t.by === by).length;
  const spend = by === "autopilot" ? f.runs : f.chats.filter((c) => c.attribution !== "unattributed");
  return [merged ? sum(spend.map(totalCost)) / merged : null, merged];
}

const firstRuns = (f) => f.ci.filter((c) => c.first);
const waits = (f) => f.tickets.map((t) => t.waitHours).filter((h) => typeof h === "number");
const notOpus = (a) => !(a.models ?? []).some((m) => /opus/i.test(m));

export const STAGES = [
  ["Plan", "Is each Ticket sized right?"],
  ["Orchestrate", "Do ready Tickets get picked up?"],
  ["Build", "Do sessions work lean?"],
  ["Delegate", "Are sub-agents worth their cost?"],
  ["Prove", "Does CI pass first time, and quickly?"],
  ["Recover", "How much goes on failed runs?"],
  ["Outcome", "What a merged Ticket costs, and its bugs"],
  ["Learn", "Do retro findings get done?"],
];

// prettier-ignore
export const METRICS = [
  { stage: "Plan", id: "peak-ratio", label: "Real peak ÷ estimate (median)", unit: "×", target: "≤ 1.3×", rule: low(1.3, 2),
    measure: (f) => { const r = peakRatios(f); return [median(r), r.length]; } },
  { stage: "Orchestrate", id: "wait", label: "Hours a ready Ticket waits (median)", unit: "h", target: "≤ 24h", rule: low(24, 72),
    measure: (f) => [median(waits(f)), waits(f).length] },
  { stage: "Orchestrate", id: "stops", label: "Cap and infra stops", unit: "", target: "0", rule: low(0, 2),
    measure: (f) => [f.stops.cap + f.stops.infra, f.runs.length + f.stops.cap + f.stops.infra] },
  { stage: "Build", id: "past-150k", label: "Sessions past 150k", unit: "", target: "0", rule: low(0, 1),
    measure: (f) => count(records(f), (r) => (r.peak_context ?? 0) > 150_000) },
  { stage: "Build", id: "start", label: "Starting context (median)", unit: "tokens", target: "≤ 30k", rule: low(30_000, 45_000),
    measure: (f) => [median(records(f).map((r) => r.start_context ?? 0)), records(f).length] },
  { stage: "Build", id: "polling", label: "Polling share of spend", unit: "%", target: "< 3%", rule: low(0.03, 0.08),
    measure: (f) => [ratio(sum(records(f).map((r) => r.polling?.cost ?? 0)), sum(records(f).map(mainCost))), records(f).length] },
  { stage: "Build", id: "calls", label: "Tool calls per turn", unit: "", target: "≥ 1.5", rule: high(1.5, 1.2),
    measure: (f) => { const turns = sum(records(f).map((r) => r.turns ?? 0)); return [ratio(sum(records(f).map((r) => r.tool_calls?.total ?? 0)), turns), turns]; } },
  { stage: "Delegate", id: "sub-share", label: "Sub-agent share of spend", unit: "%", target: "≤ 30%", rule: low(0.3, 0.5),
    measure: (f) => [ratio(sum(records(f).map(subCost)), sum(records(f).map(totalCost))), records(f).length] },
  { stage: "Delegate", id: "model-mix", label: "Sub-agents not on Opus", unit: "%", target: "≥ 50%", rule: high(0.5, 0.2),
    measure: (f) => share(subagents(f), notOpus) },
  { stage: "Delegate", id: "resumes", label: "Resumed sub-agents", unit: "", target: "0", rule: low(0, 2),
    measure: (f) => count(subagents(f), (a) => a.resumed) },
  { stage: "Delegate", id: "long", label: "Sub-agents over 20 turns", unit: "", target: "0", rule: low(0, 2),
    measure: (f) => count(subagents(f), (a) => a.turns > 20) },
  { stage: "Prove", id: "first-green", label: "First CI run green", unit: "%", target: "≥ 70%", rule: high(0.7, 0.5),
    measure: (f) => share(firstRuns(f), (c) => c.conclusion === "success") },
  { stage: "Prove", id: "ci-minutes", label: "CI minutes per run (median)", unit: "min", target: "≤ 15", rule: low(15, 25),
    measure: (f) => [median(f.ci.map((c) => c.minutes)), f.ci.length] },
  { stage: "Recover", id: "failed-share", label: "Spend on failed runs", unit: "%", target: "< 10%", rule: low(0.1, 0.2),
    measure: (f) => [ratio(sum(f.runs.filter((r) => r.failed).map(totalCost)), sum(f.runs.map(totalCost))), f.runs.length] },
  { stage: "Recover", id: "retries", label: "Retried Tickets that merged", unit: "%", target: "≥ 70%", rule: high(0.7, 0.4),
    measure: (f) => share(f.retries, (t) => t.merged) },
  { stage: "Outcome", id: "auto-cost", label: "$ per merged Ticket (autopilot)", unit: "$", target: "< $3", rule: low(3, 5),
    measure: (f) => perTicket(f, "autopilot") },
  { stage: "Outcome", id: "chat-cost", label: "$ per merged Ticket (chat)", unit: "$", target: "< $3", rule: low(3, 5),
    measure: (f) => perTicket(f, "chat") },
  { stage: "Outcome", id: "first-try", label: "Autopilot Tickets merged on first try", unit: "%", target: "≥ 70%", rule: high(0.7, 0.5),
    measure: (f) => { const retried = new Set(f.retries.map((t) => t.issue)); return share(f.tickets.filter((t) => t.by === "autopilot"), (t) => !retried.has(t.issue)); } },
  { stage: "Outcome", id: "bugs", label: "Bugs within 14 days, per 10 Tickets", unit: "", target: "≤ 1", rule: low(1, 2),
    measure: (f) => [ratio(f.bugs * 10, f.tickets.length), f.tickets.length] },
  { stage: "Learn", id: "parking", label: "#268 items done ÷ added", unit: "×", target: "≥ 1", rule: high(1, 0.01),
    measure: (f) => [ratio(f.parking.done, f.parking.added), f.parking.added] },
];
