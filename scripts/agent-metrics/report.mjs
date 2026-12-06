#!/usr/bin/env node
// The weekly scorecard's data (#301, plan #297): reads this ISO week and last week from GitHub (report-collect.mjs),
// scores each (scorecard.mjs) and writes metrics.json, which map-render.mjs draws as "How the agents are doing".
//
//   node scripts/agent-metrics/report.mjs --out <metrics.json> [--history <url | file>] [--now <ISO>] [--park]
//
// --history is the last published metrics.json (the map page's own copy), so the weekly trend outlives each
// deploy; unreadable, the page starts with the two weeks read here. --park adds one line to #268 for each stage
// red two weeks running, unless an open line for that stage is already there (never a new issue). Downloaded
// artifacts are kept in $AGENT_METRICS_CACHE (default: a temp folder), so the hourly refresh downloads only new runs.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { githubReader, log, ok, repoName } from "../autopilot-github.mjs";
import { collect, PARKING_ISSUE } from "./report-collect.mjs";
import { redTwoWeeks, scorecard } from "./scorecard.mjs";

const DAY = 86_400_000;

/** Monday 00:00 UTC of `now`'s ISO week, and its label (`2026-W49`). */
export function isoWeek(now) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY);
  const thursday = new Date(start.getTime() + 3 * DAY);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const number = Math.ceil(((thursday.getTime() - yearStart) / DAY + 1) / 7);
  return { start, label: `${thursday.getUTCFullYear()}-W${String(number).padStart(2, "0")}` };
}

const within = (from, to) => (fact) => fact.at >= from && fact.at < to;

/** One week's facts out of the whole read. `parking` is that week's { done, added } on #268. */
export function weekFacts(all, { from, to, parking }) {
  const pick = (list) => list.filter(within(from, to));
  return {
    from,
    to,
    runs: pick(all.runs),
    chats: pick(all.chats),
    tickets: pick(all.tickets),
    retries: pick(all.retries),
    ci: pick(all.ci),
    stops: { cap: 0, infra: pick(all.infra).length },
    bugs: pick(all.bugs).length,
    bugRefs: pick(all.bugs).flatMap((bug) => bug.refs ?? []),
    parking,
  };
}

/** This week's #268 numbers: the change since last week's snapshot, or all-time when there is none. */
const parkingSince = (snapshot, before) =>
  before
    ? { done: Math.max(0, snapshot.done - before.done), added: Math.max(0, snapshot.total - before.total) }
    : { done: snapshot.done, added: snapshot.total };

/** The scorecard for this week, its history carrying last week and earlier ones. */
export function buildReport(all, { now, history = [] }) {
  const current = isoWeek(now);
  const last = isoWeek(new Date(current.start.getTime() - DAY));
  const lastSnapshot = history.find((h) => h.week === last.label)?.parking;
  const iso = (d) => d.toISOString();
  const lastFacts = weekFacts(all, { from: iso(last.start), to: iso(current.start), parking: { done: 0, added: 0 } }); // #268 has no history before the first report
  const lastCard = scorecard(lastFacts, { week: last.label, history });
  const kept = history.some((h) => h.week === last.label) ? history : lastCard.history;
  const facts = weekFacts(all, {
    from: iso(current.start),
    to: iso(now),
    parking: parkingSince(all.parking, lastSnapshot ?? null),
  });
  const card = scorecard(facts, { week: current.label, history: kept });
  card.history = card.history.map((h) => (h.week === current.label ? { ...h, parking: all.parking } : h));
  return { generatedAt: iso(now), ...card };
}

async function readHistory(source) {
  if (!source) return [];
  try {
    const text = existsSync(source) ? readFileSync(source, "utf8") : await (await globalThis.fetch(source)).text();
    return JSON.parse(text).history ?? [];
  } catch (error) {
    log.warn("agent_metrics.history_unavailable", { source, error: { message: String(error.message ?? error) } });
    return [];
  }
}

/** Adds one #268 line per stage red two weeks running, skipping stages that already have an open line. */
function park(read, report) {
  const stages = redTwoWeeks(report.history);
  if (stages.length === 0) return;
  const body = ok(read(`issues/${PARKING_ISSUE}`), "parking issue").body ?? "";
  const line = (stage) => `- [ ] Scorecard: the ${stage} stage has been red two weeks running (${report.week})`;
  const fresh = stages.filter((stage) => !body.includes(`- [ ] Scorecard: the ${stage} stage`));
  if (fresh.length === 0) return;
  const updated = `${body.trimEnd()}\n${fresh.map(line).join("\n")}\n`;
  execFileSync("gh", ["api", "-X", "PATCH", `repos/${repoName()}/issues/${PARKING_ISSUE}`, "-f", `body=${updated}`]);
  log.info("agent_metrics.parked", { stages: fresh });
}

async function main(argv) {
  const options = {
    out: { type: "string" },
    history: { type: "string" },
    now: { type: "string" },
    park: { type: "boolean" },
  };
  const { values } = parseArgs({ args: argv, options });
  if (!values.out) {
    process.stderr.write(
      "Usage: node scripts/agent-metrics/report.mjs --out <metrics.json> [--history <url|file>] [--now <ISO>] [--park]\n",
    );
    return 2;
  }
  const now = values.now ? new Date(values.now) : new Date();
  const read = githubReader();
  const cacheDir = process.env.AGENT_METRICS_CACHE || join(tmpdir(), "agent-metrics-artifacts");
  mkdirSync(cacheDir, { recursive: true });
  const since = new Date(isoWeek(now).start.getTime() - 7 * DAY).toISOString();
  const all = collect(read, { since, until: now.toISOString(), repo: repoName(), cacheDir });
  const report = buildReport(all, { now, history: await readHistory(values.history) });
  writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
  log.info("agent_metrics.report", {
    week: report.week,
    total: report.total,
    next: report.nextToFix.map((s) => s.stage),
  });
  if (values.park) park(read, report);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = await main(process.argv.slice(2));
