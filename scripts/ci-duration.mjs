#!/usr/bin/env node
// The PR checks budget (M0-13/AC8): a workflow run's wall time, from the earliest job start to the latest job end,
// read from the Actions API. Over budget it warns with a `ci.over_budget` annotation; it never fails the PR.
// Usage: node scripts/ci-duration.mjs --run <id>   (needs GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN)
//        node scripts/ci-duration.mjs --jobs-file <path>   (the API's jobs JSON from a file; the test seam)
// Exit 0 always, unless the arguments are wrong or the API call fails.
import { appendFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const BUDGET_MINUTES = 15;

const log = (level, event, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", event, ...fields }));

async function fetchJobs(runId) {
  const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  const url = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${runId}/jobs?per_page=100`;
  const response = await globalThis.fetch(url, {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GET ${url} answered ${response.status}`);
  return (await response.json()).jobs;
}

/** Minutes between two ISO timestamps, to one decimal. */
const minutesBetween = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 6000) / 10;

/** The run's wall time and three slowest jobs. A job still running (this one: no completed_at) ends now. */
function measure(jobs) {
  const now = new Date().toISOString();
  const started = jobs
    .filter((job) => job.started_at)
    .map((job) => ({ ...job, completed_at: job.completed_at ?? now }));
  const first = started.map((job) => job.started_at).sort()[0];
  const last = started
    .map((job) => job.completed_at)
    .sort()
    .at(-1);
  const slowest = started
    .map((job) => ({ name: job.name, minutes: minutesBetween(job.started_at, job.completed_at) }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 3);
  return { minutes: first ? minutesBetween(first, last) : 0, slowest };
}

function writeSummary({ minutes, slowest }) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const rows = slowest.map((job) => `| ${job.name} | ${job.minutes} |`);
  const verdict = minutes > BUDGET_MINUTES ? "over" : "within";
  const lines = [
    "## ci.duration",
    "",
    `Wall time: **${minutes} min** (${verdict} the ${BUDGET_MINUTES}-minute budget)`,
    "",
    "| Slowest jobs | Minutes |",
    "|---|---|",
    ...rows,
    "",
  ];
  appendFileSync(path, lines.join("\n"));
}

async function main() {
  const { values } = parseArgs({ options: { run: { type: "string" }, "jobs-file": { type: "string" } } });
  if (!values.run && !values["jobs-file"]) {
    log("error", "ci.usage", { message: "Usage: node scripts/ci-duration.mjs --run <id> | --jobs-file <path>" });
    return 1;
  }
  const jobs = values["jobs-file"]
    ? JSON.parse(readFileSync(values["jobs-file"], "utf8")).jobs
    : await fetchJobs(values.run);
  const result = measure(jobs);
  writeSummary(result);
  log("info", "ci.duration", { minutes: result.minutes, budget_minutes: BUDGET_MINUTES, slowest: result.slowest });
  if (result.minutes > BUDGET_MINUTES) {
    console.log(
      `::warning title=ci.over_budget::PR checks took ${result.minutes} minutes, over the ${BUDGET_MINUTES}-minute budget.`,
    );
  }
  return 0;
}

process.exitCode = await main().catch((error) => {
  log("error", "ci.duration_failed", { error: { message: error.message, stack: error.stack } });
  return 1;
});
