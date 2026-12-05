// `caps`: the dispatcher's daily limits (UTC day), so the autopilot never runs away (ADR 0013).
// Runs started today of autopilot-ticket.yml against AUTOPILOT_DAILY_RUN_CAP, and today's spend (the sum of the
// `autopilot-cost` artifacts' cost.json, written by autopilot-ticket.yml) against AUTOPILOT_DAILY_SPEND_CAP_USD.
// A cost.json that can't be read is an unexpected error (exit 2): the caps fail closed.
import { allPages, log, nowOf } from "./autopilot-github.mjs";

const DEFAULTS = { runCap: 40, spendCapUsd: 25, maxParallel: 3 };

const numberFromEnv = (name, fallback) => {
  const text = process.env[name];
  if (text === undefined || text === "") return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number, got ${text}`);
  return value;
};

/** How many Ticket jobs may start now, or why none may. */
function capVerdict({ runs, spentUsd }, limits) {
  const numbers = { runs, spent_usd: spentUsd };
  if (runs >= limits.runCap) return { allowed: 0, reason: "run-cap", ...numbers };
  if (spentUsd >= limits.spendCapUsd) return { allowed: 0, reason: "spend-cap", ...numbers };
  return { allowed: Math.min(limits.maxParallel, limits.runCap - runs), ...numbers };
}

function runsToday(read, day) {
  const path = `actions/workflows/autopilot-ticket.yml/runs?created=>=${day}&per_page=100`;
  return allPages(read, path, (body) => body.workflow_runs).filter((run) => run.created_at.startsWith(day)).length;
}

function spentToday(read, day) {
  const artifacts = allPages(read, "actions/artifacts?name=autopilot-cost&per_page=100", (body) => body.artifacts);
  const today = artifacts.filter((artifact) => !artifact.expired && artifact.created_at.startsWith(day));
  const total = today.reduce((sum, artifact) => {
    const cost = read.zipEntry(`actions/artifacts/${artifact.id}/zip`, "cost.json");
    return sum + (typeof cost?.total_cost_usd === "number" ? cost.total_cost_usd : 0);
  }, 0);
  return Math.round(total * 100) / 100;
}

export function caps(options, read) {
  const day = nowOf(options).toISOString().slice(0, 10);
  const limits = {
    runCap: numberFromEnv("AUTOPILOT_DAILY_RUN_CAP", DEFAULTS.runCap),
    spendCapUsd: numberFromEnv("AUTOPILOT_DAILY_SPEND_CAP_USD", DEFAULTS.spendCapUsd),
    maxParallel: numberFromEnv("AUTOPILOT_MAX_PARALLEL", DEFAULTS.maxParallel),
  };
  const verdict = capVerdict({ runs: runsToday(read, day), spentUsd: spentToday(read, day) }, limits);
  const fields = { day, ...verdict, run_cap: limits.runCap, spend_cap_usd: limits.spendCapUsd };
  if (verdict.reason) log.warn("autopilot.cap_reached", fields);
  else log.info("autopilot.caps", fields);
  const { allowed, reason, runs, spent_usd: spentUsd } = verdict;
  console.log(JSON.stringify(reason ? { allowed, reason, runs, spent_usd: spentUsd } : { allowed }));
  return 0;
}
