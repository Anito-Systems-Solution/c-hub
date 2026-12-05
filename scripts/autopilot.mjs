#!/usr/bin/env node
// The autopilot's decisions (ADR 0013, docs/agents/working-on-tickets.md §The autopilot). The workflows only call
// this CLI; every rule lives here as a pure function so it can be tested on recorded real `gh api` responses.
//
//   names          --issue <n>                  stdout {"integration":"milestone/<Mx>-<slug>","branch":"ticket/<n>-<slug>"}
//   checks-verdict --sha <sha> --self <name>    stdout `pending` | `success` (exit 0) | `failure: <names>` (exit 1)
//   pr-for-commit  --sha <sha>                  stdout {"issue":<n>,"pr":<n>} | {"skip":"<reason>"}
//   cost           --execution-file <file>      stdout the run's total_cost_usd, or 0 when it can't be read (exit 0)
//   enabled        [--value <v>]                exit 0 only when CHUB_AUTOPILOT_ENABLED is `true`; fails closed.
//                                               --value: decide on the `vars` value, for a job with no token for it
//   trusted        --issue <n>                  exit 0 and stdout {"comments":[...],"dropped":<n>} when the author
//                                               is trusted (ADR 0024); exit 1 when not
//
// Results go to stdout, JSON log lines to stderr. Exit 2 is an unexpected error (bad arguments, GitHub failing).
// Every command but `cost` reads GitHub through `gh api repos/$GITHUB_REPOSITORY/<path>`, or, with
// `--from <recording>`, from a recording: one JSON object keyed by that same <path> (query string included),
// each value `{"status": <http status>, "body": <response body>}` (tests/fixtures/recorded/github/autopilot/).
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const GREEN = new Set(["success", "skipped", "neutral"]);
const GITHUB_TIMEOUT_MS = 30_000;
const GITHUB_ATTEMPTS = 3;
const GITHUB_BACKOFF_MS = 2000;
const PAGE_SIZE = 100;
const MAX_COMMENT_PAGES = 10;

const correlationId = process.env.CHUB_CORRELATION_ID ?? process.env.GITHUB_RUN_ID ?? randomUUID();
const write =
  (level) =>
  (event, fields = {}) =>
    console.error(
      JSON.stringify({
        time: new Date().toISOString(),
        level,
        module: "scripts",
        feature: "autopilot",
        event,
        correlation_id: correlationId,
        ...fields,
      }),
    );
const log = { info: write("info"), warn: write("warn"), error: write("error") };

/** A reader of `repos/{owner}/{repo}/<path>` returning `{ status, body }`, from a recording or from `gh api`. */
function githubReader(from) {
  if (from) {
    const recording = JSON.parse(readFileSync(from, "utf8"));
    return (path) => {
      if (!(path in recording)) throw new Error(`${from} has no recorded response for ${path}`);
      return recording[path];
    };
  }
  const repo =
    process.env.GITHUB_REPOSITORY ??
    execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], {
      encoding: "utf8",
      timeout: GITHUB_TIMEOUT_MS,
    }).trim();
  const once = (path) => {
    // --include keeps the status line, so a 404 can be told apart from a 500 or no answer at all (status 0).
    const result = spawnSync("gh", ["api", "--include", `repos/${repo}/${path}`], {
      encoding: "utf8",
      timeout: GITHUB_TIMEOUT_MS,
    });
    const [head = "", ...rest] = (result.stdout ?? "").split(/\r?\n\r?\n/);
    const status = Number(/^HTTP\/\S+ (\d{3})/.exec(head)?.[1] ?? 0);
    const text = rest.join("\n\n").trim();
    // A 5xx can carry an HTML page: its body is dropped and the status alone decides.
    return { status, body: text && status < 500 ? JSON.parse(text) : null };
  };
  // Tried up to 3 times on no answer (status 0) or a 5xx; a 4xx is GitHub's final word.
  return (path) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = once(path);
      if ((response.status !== 0 && response.status < 500) || attempt === GITHUB_ATTEMPTS) return response;
      log.warn("autopilot.github.retry", { path, status: response.status, attempt });
      sleep(GITHUB_BACKOFF_MS * attempt);
    }
  };
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The body of a 200 response; anything else is an unexpected error. */
function ok(response, path) {
  if (response.status !== 200) throw new Error(`GitHub answered ${response.status} for ${path}`);
  return response.body;
}

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Lifecycle branch names: the milestone comes from the Ticket, else from its Spec. */
function branchNames(ticket, spec) {
  const milestone = ticket.milestone?.title ?? spec?.milestone?.title ?? "";
  const match = /^(M\d+)\s+(.+)$/.exec(milestone);
  if (!match) return { error: `no milestone named "M<n> <title>" on #${ticket.number} or its Spec` };
  const title = ticket.title.replace(/^M\d+-\d+[a-z]?\s+/i, "");
  return { integration: `milestone/${match[1]}-${slug(match[2])}`, branch: `ticket/${ticket.number}-${slug(title)}` };
}

/** Keeps only the newest check run of each name (a rerun replaces the first attempt); ids only grow. */
function latestByName(checkRuns) {
  const byName = new Map();
  for (const run of checkRuns) {
    if ((byName.get(run.name)?.id ?? -1) < run.id) byName.set(run.name, run);
  }
  return [...byName.values()];
}

/** Waits for every other check on the commit, then passes only when all of them are green. */
function checksVerdict(listing, self) {
  if (listing.total_count > listing.check_runs.length) {
    return {
      verdict: "failure",
      failed: [{ name: `more than ${listing.check_runs.length} check runs, not all read` }],
    };
  }
  const others = latestByName(listing.check_runs.filter((run) => run.name !== self));
  // No other check yet means the workflows haven't registered theirs: wait rather than pass an empty commit.
  if (others.length === 0) return { verdict: "pending", running: [] };
  const running = others.filter((run) => run.status !== "completed");
  if (running.length > 0) return { verdict: "pending", running: running.map((run) => run.name) };
  const failed = others.filter((run) => !GREEN.has(run.conclusion));
  if (failed.length > 0) {
    return { verdict: "failure", failed: failed.map((run) => ({ name: run.name, url: run.html_url })) };
  }
  return { verdict: "success" };
}

/** The Ticket a merge closes: only a merged PR from `ticket/<n>-*` or `bug/<n>-*` maps to one. */
function prForCommit(pulls, sha) {
  const pr = pulls.find((pull) => pull.merged_at && pull.merge_commit_sha === sha);
  if (!pr) return { skip: "no-merged-pr" };
  const match = /^(?:ticket|bug)\/(\d+)(?:-|$)/.exec(pr.head.ref);
  if (!match) return { skip: "not-a-ticket-branch" };
  return { issue: Number(match[1]), pr: pr.number };
}

/** total_cost_usd from the last `result` message of a claude-code-action execution file (a JSON array). */
function costOf(text) {
  const result = [JSON.parse(text)].flat().findLast((message) => message?.type === "result");
  if (typeof result?.total_cost_usd !== "number") return { reason: "no result message" };
  return { cost: result.total_cost_usd };
}

/** The kill switch: only a readable `true` lets the autopilot go on. */
function killSwitch(response) {
  if (response.status === 200) {
    const value = String(response.body?.value ?? "").trim();
    return value === "true" ? { isEnabled: true } : { isEnabled: false, reason: "off", value };
  }
  if (response.status === 404) return { isEnabled: false, reason: "unset" };
  return { isEnabled: false, unavailable: true, status: response.status };
}

/** Whether the issue's author is trusted, and its comments with every untrusted one dropped. */
function trustedInput(issue, comments) {
  if (!TRUSTED.has(issue.author_association)) return { isTrusted: false };
  const kept = comments
    .filter((comment) => TRUSTED.has(comment.author_association))
    .map((comment) => ({
      author: comment.user.login,
      association: comment.author_association,
      created_at: comment.created_at,
      body: comment.body,
    }));
  return { isTrusted: true, comments: kept, dropped: comments.length - kept.length };
}

const issueNumber = (options) => {
  const number = Number(options.issue);
  if (!Number.isInteger(number) || number <= 0) throw new Error("--issue <n> is required");
  return number;
};
const required = (options, name) => {
  if (!options[name]) throw new Error(`--${name} is required`);
  return options[name];
};

function names(options, read) {
  const number = issueNumber(options);
  const ticket = ok(read(`issues/${number}`), `issues/${number}`);
  const parent = read(`issues/${number}/parent`);
  const spec = parent.status === 404 ? null : ok(parent, `issues/${number}/parent`);
  const result = branchNames(ticket, spec);
  if (result.error) throw new Error(result.error);
  log.info("autopilot.names.resolved", { issue: number, spec: spec?.number ?? null, ...result });
  console.log(JSON.stringify(result));
  return 0;
}

function checks(options, read) {
  const sha = required(options, "sha");
  const path = `commits/${sha}/check-runs?per_page=100`;
  const result = checksVerdict(ok(read(path), path), required(options, "self"));
  (result.verdict === "failure" ? log.error : log.info)("autopilot.checks.verdict", { sha, ...result });
  const failed = result.verdict === "failure";
  console.log(failed ? `failure: ${result.failed.map((run) => run.name).join(", ")}` : result.verdict);
  return failed ? 1 : 0;
}

function pullRequest(options, read) {
  const sha = required(options, "sha");
  const path = `commits/${sha}/pulls`;
  const result = prForCommit(ok(read(path), path), sha);
  log.info("autopilot.pr_for_commit", { sha, ...result });
  console.log(JSON.stringify(result));
  return 0;
}

function cost(options) {
  const file = required(options, "execution-file");
  // Cost is bookkeeping: a missing figure is a warning and 0, never a reason to stop a Ticket closing.
  let result = {};
  try {
    result = costOf(readFileSync(file, "utf8"));
  } catch (error) {
    log.warn("autopilot.cost.missing", { file, reason: `unreadable: ${error.message}` });
  }
  if (result.reason) log.warn("autopilot.cost.missing", { file, reason: result.reason });
  if (result.cost !== undefined) log.info("autopilot.cost.read", { file, total_cost_usd: result.cost });
  console.log(String(result.cost ?? 0));
  return 0;
}

function enabled(options, read) {
  const response =
    options.value === undefined
      ? read("actions/variables/CHUB_AUTOPILOT_ENABLED")
      : { status: options.value === "" ? 404 : 200, body: { value: options.value } };
  const result = killSwitch(response);
  if (result.isEnabled) log.info("autopilot.enabled", { source: options.value === undefined ? "api" : "vars" });
  else if (result.unavailable) log.error("autopilot.guard_unavailable", { status: result.status });
  else log.warn("autopilot.disabled", { reason: result.reason, value: result.value });
  return result.isEnabled ? 0 : 1;
}

function trusted(options, read) {
  const number = issueNumber(options);
  const issue = ok(read(`issues/${number}`), `issues/${number}`);
  const fields = { issue: number, author: issue.user.login, association: issue.author_association };
  // Read comments only for a trusted author: an untrusted issue never gets further than this.
  const comments = TRUSTED.has(issue.author_association) ? allComments(number, read) : [];
  const result = trustedInput(issue, comments);
  if (!result.isTrusted) {
    log.warn("autopilot.untrusted_author", fields);
    return 1;
  }
  if (result.dropped > 0) log.warn("autopilot.comments_dropped", { issue: number, count: result.dropped });
  log.info("autopilot.trusted", { ...fields, comments: result.comments.length });
  console.log(JSON.stringify({ comments: result.comments, dropped: result.dropped }));
  return 0;
}

/** Every comment, page by page: a dropped page would silently drop trusted instructions, so too many fails. */
function allComments(number, read) {
  const comments = [];
  for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
    const path = `issues/${number}/comments?per_page=${PAGE_SIZE}${page === 1 ? "" : `&page=${page}`}`;
    const batch = ok(read(path), path);
    comments.push(...batch);
    if (batch.length < PAGE_SIZE) return comments;
  }
  throw new Error(`#${number} has more than ${MAX_COMMENT_PAGES * PAGE_SIZE} comments, not all read`);
}

const COMMANDS = { names, "checks-verdict": checks, "pr-for-commit": pullRequest, cost, enabled, trusted };

function main(argv) {
  const command = COMMANDS[argv[0]];
  try {
    if (!command) throw new Error(`usage: autopilot.mjs <${Object.keys(COMMANDS).join("|")}> [options]`);
    const { values } = parseArgs({
      args: argv.slice(1),
      options: Object.fromEntries(
        ["issue", "sha", "self", "from", "execution-file", "value"].map((name) => [name, { type: "string" }]),
      ),
    });
    const offline = command === cost || (command === enabled && values.value !== undefined);
    return command(values, offline ? null : githubReader(values.from));
  } catch (error) {
    // The kill switch fails closed with its own event; everything else is an unexpected error.
    if (command === enabled) {
      log.error("autopilot.guard_unavailable", { error: error.message });
      return 1;
    }
    log.error("autopilot.failed", { command: argv[0] ?? null, error: error.message });
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
