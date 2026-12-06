// Why an autopilot attempt failed, in words a retry can act on (#302). `failure-details` reads either an ended
// autopilot-ticket run (`--run`: its failed jobs) or a PR head (`--sha`: its failing checks) and prints a short
// Markdown block: the failing checks, each failed job's failed step, and the last error lines from its annotations
// and log. The release and autopilot-pr-failed jobs append it to the `<!-- autopilot:attempt failed -->` comment,
// and `previous-failure` hands that comment to the retry's brief. Best effort: a part GitHub can't give is left
// out, and nothing here ever stops a claim being released.
import { readFileSync } from "node:fs";
import { log, required } from "./autopilot-github.mjs";

const FAILED_MARKER = "<!-- autopilot:attempt failed -->";
const ENDED_BADLY = new Set(["failure", "timed_out", "startup_failure"]);
const MAX_JOBS = 2;
const MAX_ERROR_LINES = 8;
const MAX_LINE_CHARS = 200;
const LINES_BEFORE_ERROR = 30;
const ERROR_LINE = /\b(?:error|fail(?:ed|ure)?|fatal|denied|refused|exception|assert\w*)\b|✗|×/i;
/** Lines that say a step failed without saying why. */
const NOISE = /Process completed with exit code|has been deprecated/i;
// A log line is `<ISO time> <text>`, with terminal colours and `##[error]`-style workflow commands.
const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*[A-Za-z]`, "g");
const COMMAND = /^##\[\w+\]/;

const clean = (line) =>
  line.replace(TIMESTAMP, "").replace(ANSI, "").replace(COMMAND, "").replace(/`/g, "'").trim().slice(0, MAX_LINE_CHARS);

/** Reads `path`, or undefined (with a warning) when GitHub or the recording has nothing for it. */
function tryRead(read, path, pick = (body) => body) {
  try {
    const response = read(path);
    if (response.status === 200) return pick(response.body);
    log.warn("autopilot.failure_details.missing", { path, status: response.status });
  } catch (error) {
    log.warn("autopilot.failure_details.missing", { path, error: error.message });
  }
  return undefined;
}

/** The lines just before a log's first `##[error]`, where a failed step says why; else its error-looking lines. */
export function logErrors(text) {
  const lines = (text ?? "").split(/\r?\n/);
  const stop = lines.findIndex((line) => line.includes("##[error]"));
  const window = stop === -1 ? lines : lines.slice(Math.max(0, stop - LINES_BEFORE_ERROR), stop);
  return window.map(clean).filter((line) => line !== "" && ERROR_LINE.test(line) && !NOISE.test(line));
}

/** One failed job's failed step and error lines. */
function jobDetails(read, job) {
  const steps = job.steps ?? tryRead(read, `actions/jobs/${job.id}`, (body) => body.steps) ?? [];
  const step = steps.find((candidate) => ENDED_BADLY.has(candidate.conclusion))?.name;
  const notes = tryRead(read, `check-runs/${job.id}/annotations`) ?? [];
  const annotated = notes
    .filter((note) => note.annotation_level === "failure" && !NOISE.test(note.message))
    .map((note) => clean(note.message));
  const logged = job.conclusion === "failure" ? logErrors(read.text?.(`actions/jobs/${job.id}/logs`)) : [];
  return { job: job.name, step: step ?? null, errors: [...annotated, ...logged] };
}

/** Keeps only the newest check run of each name (a rerun replaces the first attempt); ids only grow. */
export function latestByName(checkRuns) {
  const byName = new Map();
  for (const run of checkRuns) if ((byName.get(run.name)?.id ?? -1) < run.id) byName.set(run.name, run);
  return [...byName.values()];
}

/** What failed: `{ checks, jobs: [{ job, step, errors }] }`, from a run's jobs or a commit's checks. */
export function failureOf(read, { runId = null, sha = null, self = null }) {
  if (runId !== null) {
    const jobs = tryRead(read, `actions/runs/${runId}/jobs?per_page=100`, (body) => body.jobs) ?? [];
    const failed = jobs.filter((job) => ENDED_BADLY.has(job.conclusion)).slice(0, MAX_JOBS);
    return { checks: [], jobs: failed.map((job) => jobDetails(read, job)) };
  }
  const runs = tryRead(read, `commits/${sha}/check-runs?per_page=100`, (body) => body.check_runs) ?? [];
  const failing = latestByName(runs.filter((run) => run.name !== self)).filter((run) =>
    ENDED_BADLY.has(run.conclusion),
  );
  return {
    checks: failing.map((run) => run.name),
    jobs: failing.slice(0, MAX_JOBS).map((run) => jobDetails(read, { ...run, steps: undefined })),
  };
}

/** The Markdown block for the attempt marker; "" when nothing more is known than the reason already says. */
export function renderFailure({ checks, jobs }) {
  const lines = [];
  if (checks.length > 0) lines.push(`Failing checks: ${checks.join(", ")}`);
  for (const { job, step, errors } of jobs) {
    if (step) lines.push(`Failed step: ${job} › ${step}`);
    const unique = [...new Set(errors)].slice(-MAX_ERROR_LINES);
    if (unique.length > 0) lines.push(`Last errors (${job}):`, "", ...unique.map((line) => `    ${line}`), "");
  }
  return lines.join("\n").trim();
}

export function failureDetails(options, read) {
  const runId = options.run === undefined ? null : Number(options.run);
  const sha = options.sha ?? null;
  if (runId === null && sha === null) throw new Error("failure-details needs --run <id> or --sha <sha>");
  const failure = failureOf(read, { runId, sha, self: options.self ?? null });
  log.info("autopilot.failure_details", {
    run: runId,
    sha,
    checks: failure.checks,
    steps: failure.jobs.map(({ job, step }) => `${job} › ${step}`),
  });
  const text = renderFailure(failure);
  if (text) console.log(text);
  return 0;
}

/** The newest failed-attempt marker in `trusted --issue` output, or "Unknown." when there is none. */
export function lastFailure(trusted) {
  const markers = (trusted.comments ?? []).filter((comment) => comment.body.startsWith(FAILED_MARKER));
  return markers.at(-1)?.body ?? "Unknown.";
}

export function previousFailure(options) {
  const file = required(options, "trusted");
  console.log(lastFailure(JSON.parse(readFileSync(file, "utf8"))));
  return 0;
}
