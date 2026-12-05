// Carries out the sweep's plan (autopilot-sweep.mjs) with `gh`, as the machine user (the dispatcher's
// BOT_GITHUB_TOKEN). One action failing is logged and reported on that action; the rest still run, so one stuck
// thing never stops the line.
import { spawnSync } from "node:child_process";
import { log, repoName } from "./autopilot-github.mjs";
import { DEFERRED_MARKER, SYNC_BRANCH } from "./autopilot-sweep-read.mjs";

const GITHUB_TIMEOUT_MS = 30_000;
const RESET = "To hand it back: remove `ready-for-human` and delete the `autopilot:attempt` comments.";

function gh(args, input) {
  const result = spawnSync("gh", args, { encoding: "utf8", timeout: GITHUB_TIMEOUT_MS, input });
  if (result.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${String(result.stderr).trim()}`);
  return result.stdout.trim();
}

/** The GitHub calls each action needs; `repo` is `owner/name`. */
function writers(repo) {
  const api = (method, path, body) =>
    gh(["api", "-X", method, `repos/${repo}/${path}`, "--input", "-"], JSON.stringify(body));
  const comment = (issue, body) => gh(["issue", "comment", String(issue), "--repo", repo, "--body", body]);
  const edit = (issue, flags) => gh(["issue", "edit", String(issue), "--repo", repo, ...flags]);
  const get = (path) => JSON.parse(gh(["api", `repos/${repo}/${path}`]));
  const pr = (verb, number, flags = []) => gh(["pr", verb, String(number), "--repo", repo, ...flags]);
  return { api, get, comment, edit, pr, repo };
}

function releaseClaim(action, w) {
  const run = action.url ? `\nRun: ${action.url}` : "";
  const body =
    action.verdict === "infra"
      ? `<!-- autopilot:attempt infra next=${action.next} -->\nAutopilot hit an infrastructure failure (${action.reason}); no attempt used. The stale claim was released.\n${run}`
      : `<!-- autopilot:attempt failed -->\nAutopilot attempt failed.\n\nReason: The claim went stale with no live run (${action.reason}).${run}`;
  w.comment(action.issue, body);
  w.edit(action.issue, ["--remove-label", "in-progress", "--remove-assignee", action.login]);
  if (!action.step_aside) return;
  w.edit(action.issue, ["--add-label", "ready-for-human", "--add-assignee", action.notify]);
  w.comment(
    action.issue,
    `@${action.notify} the autopilot stepped aside on this Ticket after two failed attempts.\n\n${RESET}`,
  );
}

function closePr(action, w) {
  w.pr("close", action.pr, [
    "--delete-branch",
    "--comment",
    "Closed by the autopilot sweep: green but conflicting with its base for over an hour. The Ticket is rebuilt from the current integration branch.",
  ]);
}

function markConflict(action, w) {
  w.comment(
    action.issue,
    `<!-- autopilot:attempt conflict -->\nAutopilot PR #${action.pr} conflicted with its base and was closed; the Ticket will be rebuilt.\n\nReason: PR #${action.pr} conflicted with the integration branch.`,
  );
  // The sweep runs as the machine user, whose claim this is.
  w.edit(action.issue, ["--remove-label", "in-progress", "--remove-assignee", "@me"]);
}

function fileRedBug(action, w) {
  const failed = action.failed.length > 0 ? action.failed.map((name) => `- ${name}`).join("\n") : "- (no failed job)";
  const body = `The latest \`required\` run on \`${action.branch}\` failed.\n\nRun: ${action.url}\n\nFailing checks:\n${failed}`;
  if (action.issue) {
    w.api("PATCH", `issues/${action.issue}`, { body });
    return;
  }
  const milestone = action.milestone === null ? {} : { milestone: action.milestone };
  w.api("POST", "issues", { title: action.title, body, labels: action.labels, ...milestone });
}

/**
 * Opens the sync PR from `sync/main-<sha>`, a branch on a new commit with main's tree whose only parent is main's
 * head. autopilot-ticket runs dispatch at main, so their check runs attach to main's head commit; a PR whose head is
 * that commit would pick them up, and `required / all-checks` would wait for and fail with them.
 */
function syncPr(action, w) {
  const main = w.get(`commits/${action.from}`);
  const commit = JSON.parse(
    w.api("POST", "git/commits", { message: action.title, tree: main.commit.tree.sha, parents: [main.sha] }),
  );
  const head = `${SYNC_BRANCH}${main.sha.slice(0, 7)}`;
  w.api("POST", "git/refs", { ref: `refs/heads/${head}`, sha: commit.sha });
  const body = `\`main\` has ${action.ahead_by} commit(s) that \`${action.base}\` lacks, up to ${main.sha}. Opened by the autopilot sweep.`;
  const url = gh([
    "pr",
    "create",
    "--repo",
    w.repo,
    "--base",
    action.base,
    "--head",
    head,
    "--title",
    action.title,
    "--body",
    body,
  ]);
  w.pr("merge", url, ["--auto", "--squash"]);
}

function flagSyncConflict(action, w) {
  w.pr("edit", action.pr, ["--add-label", "ready-for-human"]);
  w.pr("comment", action.pr, [
    "--body",
    `@${action.notify} this sync PR conflicts with \`${action.base}\` and needs a person to resolve it.`,
  ]);
}

function defer(action, w) {
  for (const { issue, id } of [{ issue: action.issue, id: action.id }, ...action.also]) {
    w.api("DELETE", `issues/${action.from}/sub_issue`, { sub_issue_id: id });
    w.api("POST", `issues/${action.to}/sub_issues`, { sub_issue_id: id });
    if (action.before_id) {
      w.api("PATCH", `issues/${action.to}/sub_issues/priority`, { sub_issue_id: id, before_id: action.before_id });
    }
    w.api("PATCH", `issues/${issue}`, { milestone: action.milestone });
  }
  const moved = action.also.map((a) => `#${a.issue}`).join(", ");
  w.comment(
    action.issue,
    `${DEFERRED_MARKER}\n@${action.notify} this Ticket waited for a person for over a day, so the autopilot deferred it to the next milestone (Spec #${action.to})${moved ? `, with ${moved}, which it blocks` : ""}. The line goes on without it.\n\n${RESET}`,
  );
}

const EXECUTORS = {
  "release-claim": releaseClaim,
  "update-branch": (action, w) => w.pr("update-branch", action.pr),
  "close-pr": closePr,
  "mark-conflict": markConflict,
  "file-red-bug": fileRedBug,
  "sync-pr": syncPr,
  "flag-sync-conflict": flagSyncConflict,
  defer,
};

/** Runs every action in order; a failed one carries its `error`. */
export function executeSweep(actions) {
  if (actions.length === 0) return actions;
  const w = writers(repoName());
  return actions.map((action) => {
    try {
      EXECUTORS[action.type](action, w);
      log.info("autopilot.sweep.done", { type: action.type, issue: action.issue ?? null, pr: action.pr ?? null });
      return action;
    } catch (error) {
      log.error("autopilot.sweep.action_failed", {
        type: action.type,
        issue: action.issue ?? null,
        error: error.message,
      });
      return { ...action, error: error.message };
    }
  });
}
