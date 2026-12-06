// Carries out the sweep's plan (autopilot-sweep.mjs) with `gh`, as the machine user (the dispatcher's
// BOT_GITHUB_TOKEN). One action failing is logged and reported on that action; the rest still run, so one stuck
// thing never stops the line.
import { spawnSync } from "node:child_process";
import { log, repoName } from "./autopilot-github.mjs";
import { DEFERRED_MARKER, SYNC_BRANCH } from "./autopilot-sweep-read.mjs";
import { buildSyncHead } from "./autopilot-sync.mjs";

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
  // A PR's labels go through REST: `gh pr edit` reads review requests' team and org fields, which need `read:org`,
  // and the machine user's token has only `repo` (#279).
  const label = (number, name) => api("POST", `issues/${number}/labels`, { labels: [name] });
  return { api, get, comment, edit, label, pr, repo };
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

/** The git calls buildSyncHead needs, made through GitHub's API. */
function githubGit(w) {
  return {
    treeOf: (sha) => w.get(`git/commits/${sha}`).tree.sha,
    commit: (tree, parents, message) => JSON.parse(w.api("POST", "git/commits", { message, tree, parents })).sha,
    branch: (name, sha) => w.api("POST", "git/refs", { ref: `refs/heads/${name}`, sha }),
    merge: (name, head, message) => {
      try {
        w.api("POST", "merges", { base: name, head, commit_message: message });
        return { merged: true };
      } catch (error) {
        log.warn("autopilot.sync_conflict", { branch: name, main: head, error: error.message });
        return { conflict: true, reason: error.message };
      }
    },
  };
}

/** Flags the sync PR; `action.pr` is its number, or its URL straight from `gh pr create`. */
function flagSyncConflict(action, w, reason = "it conflicts") {
  w.label(String(action.pr).split("/").pop(), "ready-for-human");
  w.pr("comment", action.pr, [
    "--body",
    `@${action.notify} this sync PR can't merge into \`${action.base}\` (${reason}) and needs a person to resolve it.`,
  ]);
}

/**
 * Opens the sync PR from `sync/main-<sha>`, named for the main commit it carries. Its head merges main into the
 * integration branch with the last synced main commit as the merge base (autopilot-sync.mjs), so only main's new
 * commits apply. It is never main's head commit: autopilot-ticket runs dispatch at main, so their check runs attach to
 * main's head, and a PR whose head is that commit would pick them up and fail `required / all-checks`.
 *
 * When that merge fails (a real conflict, or GitHub refuses it), the branch is moved to a commit with main's tree on
 * main's head, the PR opened anyway and flagged `ready-for-human` with the reason.
 */
function syncPr(action, w) {
  const main = w.get(`commits/${action.from}`);
  const base = w.get(`git/ref/heads/${action.base}`).object.sha;
  const head = `${SYNC_BRANCH}${main.sha.slice(0, 7)}`;
  const git = githubGit(w);
  const { last_synced: lastSynced, title } = action;
  const built = buildSyncHead(git, { base, main: main.sha, lastSynced, branch: head, title });
  if (built.conflict) {
    const sha = git.commit(main.commit.tree.sha, [main.sha], title);
    w.api("PATCH", `git/refs/heads/${head}`, { sha, force: true });
  }
  const since = lastSynced ? ` since ${lastSynced}` : "";
  const body = `\`main\` has ${action.ahead_by} commit(s)${since} that \`${action.base}\` lacks, up to ${main.sha}. Opened by the autopilot sweep.`;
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
    title,
    "--body",
    body,
  ]);
  if (!built.conflict) {
    w.pr("merge", url, ["--auto", "--squash"]);
    return;
  }
  const resolve = lastSynced ? `; merge main with ${lastSynced} as the merge base` : "";
  flagSyncConflict({ ...action, pr: url }, w, `${built.reason}${resolve}`);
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
  "flag-sync-conflict": (action, w) => flagSyncConflict(action, w),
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
