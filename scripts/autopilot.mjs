#!/usr/bin/env node
// The autopilot's decisions (ADR 0013, docs/agents/working-on-tickets.md §The autopilot). The workflows only call
// this CLI; every rule lives here as a pure function so it can be tested on recorded real `gh api` responses.
//
//   names          --issue <n>                  stdout {"integration":"milestone/<Mx>-<slug>","branch":"ticket/<n>-<slug>"};
//                                               "integration" is `main` for a bug that touches only machinery
//   checks-verdict --sha <sha> --self <name>    stdout `pending` | `success` (exit 0) | `failure: <names>` (exit 1)
//   pr-for-commit  --sha <sha> [--branch <b>]   stdout {"issue":<n>,"pr":<n>} | {"skip":"<reason>"}; --branch: the
//                                               branch merged into (on `main` only the App's bug PRs count)
//   cost           --execution-file <file>      stdout the run's total_cost_usd, or 0 when it can't be read (exit 0)
//   enabled        [--value <v>]                exit 0 only when CHUB_AUTOPILOT_ENABLED is `true`; fails closed.
//                                               --value: decide on the `vars` value, for a job with no token for it
//   trusted        --issue <n>                  exit 0 and stdout {"comments":[...],"dropped":<n>} when the author
//                                               is trusted (ADR 0024); exit 1 when not
//   caps           [--now <ISO>]                stdout {"allowed":<n>} | {"allowed":0,"reason":"run-cap"|"spend-cap",
//                                               "runs":<n>,"spent_usd":<x>} (autopilot-caps.mjs)
//   attempts       --issue <n>                  stdout {"next":"build"} | {"next":"retry","pr":<n|null>} |
//                                               {"next":"step-aside","reasons":[...],"notify":"<login>"}
//   select         --max <n> [--now <ISO>]      stdout the dispatcher's matrix: [{"issue","kind","next","pr","effort"}]
//                                               (autopilot-select.mjs, autopilot-attempts.mjs)
//   classify-failure --run <id> [--issue <n>] [--now <ISO>]
//                                               stdout `attempt` | `infra next=<ISO>` (autopilot-classify.mjs)
//   failure-details (--run <id> | --sha <sha> [--self <name>])
//                                               stdout a Markdown block: failing checks, failed steps, last error
//                                               lines; "" when nothing is known (autopilot-failure.mjs)
//   previous-failure --trusted <file>           stdout the newest failed-attempt marker in `trusted` output, for a
//                                               retry's brief; `Unknown.` when there is none
//   sweep          [--dry-run] [--now <ISO>]    stdout {"actions":[{"type",…}],"paused":<bool>}; writes as the machine
//                                               user unless --dry-run (autopilot-sweep*.mjs)
//
// Results go to stdout, JSON log lines to stderr. Exit 2 is an unexpected error (bad arguments, GitHub failing).
// Every command but `cost` reads GitHub through `gh api repos/$GITHUB_REPOSITORY/<path>`, or, with
// `--from <recording>`, from a recording: one JSON object keyed by that same <path> (query string included),
// each value `{"status": <http status>, "body": <response body>}` (tests/fixtures/recorded/github/autopilot/).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  allComments,
  githubReader,
  integrationBranch,
  isMachineryBug,
  issueNumber,
  log,
  ok,
  required,
  ticketBranch,
  TRUSTED,
} from "./autopilot-github.mjs";
import { attempts } from "./autopilot-attempts.mjs";
import { caps } from "./autopilot-caps.mjs";
import { frontier, select } from "./autopilot-select.mjs";
import { classifyFailure } from "./autopilot-classify.mjs";
import { failureDetails, latestByName, previousFailure } from "./autopilot-failure.mjs";
import { sweep } from "./autopilot-sweep.mjs";

const GREEN = new Set(["success", "skipped", "neutral"]);

/** Lifecycle branch names: the milestone comes from the Ticket, else from its Spec. */
function branchNames(ticket, spec) {
  const integration = integrationBranch(ticket.milestone?.title ?? spec?.milestone?.title);
  if (!integration) return { error: `no milestone named "M<n> <title>" on #${ticket.number} or its Spec` };
  return { integration, branch: ticketBranch(ticket) };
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

/**
 * The Ticket a merge closes: only a merged PR from `ticket/<n>-*` or `bug/<n>-*` maps to one. On `main` only the App's
 * machinery bugs do (ADR 0030); a person's merge there is attended work that closes itself.
 */
function prForCommit(pulls, sha, branch) {
  const pr = pulls.find((pull) => pull.merged_at && pull.merge_commit_sha === sha);
  if (!pr) return { skip: "no-merged-pr" };
  const match = /^(ticket|bug)\/(\d+)(?:-|$)/.exec(pr.head.ref);
  if (!match) return { skip: "not-a-ticket-branch" };
  if (branch === "main" && match[1] !== "bug") return { skip: "not-a-bug-branch" };
  if (branch === "main" && pr.user?.type !== "Bot") return { skip: "not-the-autopilot" };
  return { issue: Number(match[2]), pr: pr.number };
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

/** A bug with no milestone and no Spec is built in the current milestone (the earliest open Spec with open work). */
const homeless = (ticket, read) => (ticket.milestone ? null : frontier(read).spec);

/** The Spec a Ticket or bug belongs to: its parent, else (a bug with no milestone) the current milestone's. */
function specOf(ticket, read) {
  const parent = read(`issues/${ticket.number}/parent`);
  return parent.status === 404 ? homeless(ticket, read) : ok(parent, `issues/${ticket.number}/parent`);
}

function names(options, read) {
  const number = issueNumber(options);
  const ticket = ok(read(`issues/${number}`), `issues/${number}`);
  // A bug that touches only machinery goes to main, which the autopilot runs from; the sync PR carries it on (ADR 0030).
  const machinery = isMachineryBug(ticket);
  const spec = machinery ? null : specOf(ticket, read);
  const result = machinery ? { integration: "main", branch: ticketBranch(ticket) } : branchNames(ticket, spec);
  if (result.error) throw new Error(result.error);
  log.info("autopilot.names.resolved", { issue: number, spec: spec?.number ?? null, machinery, ...result });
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
  const result = prForCommit(ok(read(path), path), sha, options.branch);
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

// One entry per subcommand, each `(options, read) => exit code`; a new command adds its entry here and any new
// option name to OPTIONS.
const COMMANDS = {
  names,
  "checks-verdict": checks,
  "pr-for-commit": pullRequest,
  cost,
  enabled,
  trusted,
  caps,
  select,
  attempts,
  "classify-failure": classifyFailure,
  "failure-details": failureDetails,
  "previous-failure": previousFailure,
  sweep,
};
const OPTIONS = ["issue", "sha", "self", "from", "execution-file", "value", "max", "now", "run", "branch", "trusted"];
const FLAGS = ["dry-run"];

function main(argv) {
  const command = COMMANDS[argv[0]];
  try {
    if (!command) throw new Error(`usage: autopilot.mjs <${Object.keys(COMMANDS).join("|")}> [options]`);
    const { values } = parseArgs({
      args: argv.slice(1),
      options: Object.fromEntries([
        ...OPTIONS.map((name) => [name, { type: "string" }]),
        ...FLAGS.map((name) => [name, { type: "boolean" }]),
      ]),
    });
    const offline =
      command === cost || command === previousFailure || (command === enabled && values.value !== undefined);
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
