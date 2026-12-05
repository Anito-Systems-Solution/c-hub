// `classify-failure`: whether an ended autopilot run failed for an infrastructure reason (no attempt used) or as an
// attempt (ADR 0013, working-on-tickets.md §The autopilot). Reads the run, its jobs, each failed job's annotations
// and log tail, and the claude-code-action execution file: the run's `session-<issue>` artifact
// (`claude-execution-output.json`, uploaded by autopilot-ticket.yml), which also names the issue when `--issue`
// isn't given. `infra` is an Anthropic usage limit, an HTTP 429 or 529 (overloaded), a GitHub 5xx, a lost runner,
// or a cancellation that `timeout-minutes` didn't cause. An infra failure waits 1, 2, 4 … up to 24 hours, doubling
// for each earlier infra marker on the issue.
import { allComments, allPages, log, nowOf, ok, required, TRUSTED } from "./autopilot-github.mjs";

const HOUR_MS = 3_600_000;
const MAX_BACKOFF_HOURS = 24;
const LOG_TAIL_LINES = 100;
const EXECUTION_TAIL_MESSAGES = 3;
const MAX_JOBS_READ = 2;
const EXECUTION_FILE = "claude-execution-output.json";
const ENDED_BADLY = new Set(["failure", "cancelled", "timed_out", "startup_failure"]);
const TIMEOUT = /exceeded the maximum execution time/i;
// Checked in order; the first match names the reason. Status codes need their context, so a test's line number
// or a commit sha is never read as one.
const INFRA = [
  ["usage-limit", /usage limit|rate_limit_error|\b(?:HTTP|status|API Error:?)\s*429\b|Too Many Requests/i],
  ["overloaded", /overloaded_error|\b(?:HTTP|status|API Error:?)\s*529\b/i],
  [
    "github-5xx",
    /\b(?:HTTP\/[\d.]+|status(?: code)?:?|returned)\s*5(?:00|02|03|04)\b|\b5(?:00|02|03|04) (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i,
  ],
  ["lost-runner", /runner has received a shutdown signal|lost communication with the server/i],
];
export const INFRA_MARKER = /<!-- autopilot:attempt infra next=\S+ -->/;

/** `infra` or `attempt`, with the reason, from what the run left behind. */
function classifyEvidence({ conclusions, texts }) {
  const text = texts.join("\n");
  if (TIMEOUT.test(text)) return { verdict: "attempt", reason: "timeout-minutes" };
  const infra = INFRA.find(([, pattern]) => pattern.test(text));
  if (infra) return { verdict: "infra", reason: infra[0] };
  if (conclusions.includes("cancelled")) return { verdict: "infra", reason: "cancelled" };
  return { verdict: "attempt", reason: "failed" };
}

/** When an infra failure may be retried: 1 hour, doubled for each earlier infra marker, at most 24 hours. */
export function backoff(comments, now) {
  const earlier = comments.filter(
    (comment) => TRUSTED.has(comment.author_association) && INFRA_MARKER.test(comment.body),
  ).length;
  const delayHours = Math.min(MAX_BACKOFF_HOURS, 2 ** earlier);
  return { next: new Date(now.getTime() + delayHours * HOUR_MS).toISOString(), delayHours, earlier };
}

const tail = (text, lines) => (text ?? "").split("\n").slice(-lines).join("\n");

/** The execution file's last messages, or "" when the run uploaded none or it can't be read. */
function executionTail(read, artifact) {
  if (!artifact) return "";
  try {
    const messages = [read.zipEntry(`actions/artifacts/${artifact.id}/zip`, EXECUTION_FILE)].flat();
    return messages
      .slice(-EXECUTION_TAIL_MESSAGES)
      .map((message) => JSON.stringify(message))
      .join("\n");
  } catch (error) {
    log.warn("autopilot.execution_missing", { artifact: artifact.id, error: error.message });
    return "";
  }
}

/** A dispatcher run holds every item's jobs; its matrix job names start `build (<issue>, …`. */
function jobsFor(jobs, issue) {
  const own = issue ? jobs.filter((job) => new RegExp(`\\(${issue}\\b`).test(job.name)) : [];
  return own.length > 0 ? own : jobs;
}

/** What a run left behind to classify it by, and the issue its session artifact names. */
function evidenceOf(read, runId, issue) {
  const path = `actions/runs/${runId}`;
  const run = ok(read(path), path);
  const jobs = allPages(read, `${path}/jobs?per_page=100`, (body) => body.jobs);
  const artifacts = allPages(read, `${path}/artifacts?per_page=100`, (body) => body.artifacts);
  const session = artifacts.find((artifact) => /^session-\d+$/.test(artifact.name));
  const issueOf = issue ?? (session ? Number(session.name.slice("session-".length)) : null);
  const ended = jobsFor(jobs, issueOf)
    .filter((job) => ENDED_BADLY.has(job.conclusion))
    .slice(0, MAX_JOBS_READ);
  const texts = [executionTail(read, session)];
  for (const job of ended) {
    const notes = ok(read(`check-runs/${job.id}/annotations`), `check-runs/${job.id}/annotations`);
    texts.push(...notes.map((note) => note.message));
    // A cancelled job's log may never have been uploaded; its annotations say why it stopped.
    if (job.conclusion === "failure") texts.push(tail(read.text(`actions/jobs/${job.id}/logs`), LOG_TAIL_LINES));
  }
  const conclusions = [run.conclusion, ...ended.map((job) => job.conclusion)];
  return { run, issue: issueOf, conclusions, texts };
}

/**
 * Classifies an ended run for the sweep and the CLI: `{ verdict, reason, issue, url, next?, delayHours? }`.
 * `comments` are the issue's comments when the caller already has them.
 */
export function classifyRun(read, { runId, issue = null, comments = null, now }) {
  const evidence = evidenceOf(read, runId, issue);
  const result = { ...classifyEvidence(evidence), issue: evidence.issue, url: evidence.run.html_url };
  if (result.verdict === "attempt") return result;
  const history = comments ?? (result.issue ? allComments(result.issue, read) : []);
  const { next, delayHours, earlier } = backoff(history, now);
  log.warn("autopilot.infra_backoff", { run: runId, issue: result.issue, next, delay_hours: delayHours, earlier });
  return { ...result, next, delayHours };
}

export function classifyFailure(options, read) {
  const runId = Number(required(options, "run"));
  const issue = options.issue === undefined ? null : Number(options.issue);
  const result = classifyRun(read, { runId, issue, now: nowOf(options) });
  log.info("autopilot.failure_classified", { run: runId, ...result });
  console.log(result.verdict === "infra" ? `infra next=${result.next}` : "attempt");
  return 0;
}
