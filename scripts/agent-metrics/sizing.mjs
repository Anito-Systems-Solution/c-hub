#!/usr/bin/env node
// Ticket sizing from measured peaks (#303, plan #297): a Ticket's `## Context budget` estimate times the measured
// ratio of real peak to estimate is its calibrated estimate. Open Tickets whose calibrated estimate passes 90k are
// too big for one session (ADR 0028) and should be split before anyone builds them.
//
//   node scripts/agent-metrics/sizing.mjs [--ratio <n>] [--park]
//
// Prints the oversize open Tickets, biggest first. --park writes them as one #268 line, replacing the open
// "Ticket sizing" line when there is one (never a new issue). The to-tickets skill states the same rule.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { allPages, githubReader, log, ok, repoName } from "../autopilot-github.mjs";
import { contextEstimate } from "./record.mjs";
import { PARKING_ISSUE } from "./report-collect.mjs";

/**
 * Median real peak ÷ `## Context budget` estimate, measured 2026-12-06 over the 7 Tickets that had both an estimate
 * and a metrics record: #19 1.5×, #301 1.8×, #300 1.8×, #302 2.3×, #20 3.4×, #21 3.5×, #214 3.8×. Update it from
 * the scorecard's "Real peak ÷ estimate (median)" once more Tickets are measured.
 */
export const SIZING_RATIO = 2.3;
/** A calibrated estimate over this is split (ADR 0028's planning estimate). */
export const SPLIT_OVER = 90_000;

/** Open Tickets whose estimate × ratio passes 90k, biggest first. Tickets with no estimate are left out. */
export function oversize(issues, ratio = SIZING_RATIO) {
  return issues
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({ number: issue.number, title: issue.title, estimate: contextEstimate(issue.body ?? "") }))
    .filter((t) => t.estimate !== null && t.estimate * ratio > SPLIT_OVER)
    .map((t) => ({ ...t, calibrated: Math.round(t.estimate * ratio) }))
    .sort((a, b) => b.calibrated - a.calibrated || a.number - b.number);
}

const LINE = "- [ ] Ticket sizing:";
const k = (tokens) => `${Math.round(tokens / 1000)}k`;

/** #268's body with one open "Ticket sizing" line listing `tickets`, or null when nothing changes. */
export function parkSizing(body, tickets, ratio = SIZING_RATIO) {
  const lines = body.trimEnd().split("\n");
  const at = lines.findIndex((l) => l.startsWith(LINE));
  if (tickets.length === 0) return null; // an open line stays until someone ticks it
  const list = tickets.map((t) => `#${t.number}`).join(" ");
  const line = `${LINE} ${tickets.length} open Tickets need splitting, their estimate × ${ratio} passes 90k (to-tickets, ADR 0028; \`node scripts/agent-metrics/sizing.mjs\` for sizes), biggest first: ${list}`;
  if (at >= 0 && lines[at] === line) return null;
  if (at >= 0) lines[at] = line;
  else lines.push(line);
  return `${lines.join("\n")}\n`;
}

function main(argv) {
  const { values } = parseArgs({ args: argv, options: { ratio: { type: "string" }, park: { type: "boolean" } } });
  const ratio = values.ratio ? Number(values.ratio) : SIZING_RATIO;
  if (!(ratio > 0)) {
    process.stderr.write("Usage: node scripts/agent-metrics/sizing.mjs [--ratio <n>] [--park]\n");
    return 2;
  }
  const read = githubReader();
  const tickets = oversize(allPages(read, "issues?state=open&labels=ticket&per_page=100"), ratio);
  for (const t of tickets) process.stdout.write(`#${t.number} ${k(t.estimate)} → ${k(t.calibrated)}  ${t.title}\n`);
  log.info("agent_metrics.sizing", { ratio, oversize: tickets.map((t) => t.number) });
  if (!values.park) return 0;
  const updated = parkSizing(ok(read(`issues/${PARKING_ISSUE}`), "parking issue").body ?? "", tickets, ratio);
  if (updated)
    execFileSync("gh", ["api", "-X", "PATCH", `repos/${repoName()}/issues/${PARKING_ISSUE}`, "-f", `body=${updated}`]);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
