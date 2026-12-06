// What the sweep reads before it plans (autopilot-sweep.mjs): stale claims (with their ended run classified), stuck
// autopilot PRs, red integration branches, main ahead of the current integration branch, Tickets due for deferral,
// and the recent infra markers. Each part reads only what its earlier answers make necessary, and leaves alone what
// is already in hand: a claim whose PR is open or whose run succeeded, a draft PR, a PR or Ticket with a person
// (`ready-for-human`), a Ticket already deferred, a red-branch bug closed after the failing run.
import { allComments, allPages, integrationBranch, ok, TRUSTED } from "./autopilot-github.mjs";
import { backoff, classifyRun, INFRA_MARKER } from "./autopilot-classify.mjs";

const HOUR_MS = 3_600_000;
const SPECS = "issues?state=open&labels=spec&per_page=100";
const TICKET_RUNS = "actions/workflows/autopilot-ticket.yml/runs";
// Every status a run has before it ends.
const LIVE = ["queued", "in_progress", "pending", "waiting", "requested"];
/** A Conventional Commit title, so the sync PR passes the PR-title gate. Found by its head, never by title. */
export const syncTitle = (base) => `chore(sync): main into ${base}`;
/** The branch prefix of a sync PR's head; `main` itself was the head before sync branches. */
export const SYNC_BRANCH = "sync/main-";
const isSyncHead = (pull) => pull.head.ref === "main" || pull.head.ref.startsWith(SYNC_BRANCH);
export const DEFERRED_MARKER = "<!-- autopilot:deferred -->";
const CLAIM = /^Claimed by @([\w-]+) \(autopilot\)/;
const AUTOPILOT_BRANCH = /^(?:ticket|bug)\/(\d+)-/;
const GREEN = new Set(["success", "skipped", "neutral"]);
const STUCK = new Set(["behind", "dirty"]);

const issueInTitle = (run) => /#(\d+)\b/.exec(run.display_title ?? "")?.[1];
const runsOf = (read, path) => ok(read(path), path).workflow_runs;
const isLabelled = (issue, name) => issue.labels.some((label) => label.name === name);
/** The issue an autopilot branch (`ticket/<n>-…`, `bug/<n>-…`) builds, or null. */
const branchIssue = (pull) => Number(AUTOPILOT_BRANCH.exec(pull.head.ref)?.[1] ?? 0) || null;

/** Open Specs in milestone order. */
function specsOf(read) {
  return allPages(read, SPECS)
    .filter((issue) => !issue.pull_request && issue.milestone)
    .sort((a, b) => a.milestone.number - b.milestone.number);
}

/**
 * The autopilot's claims: in-progress issues whose latest autopilot claim comment names an assignee. A claim with an
 * open PR from its branch is waiting for the merge, not stuck.
 */
function autopilotClaims(read, pulls) {
  const inReview = new Set(pulls.map(branchIssue));
  const claimed = allPages(read, "issues?state=open&labels=in-progress&per_page=100").filter(
    (issue) => !issue.pull_request && issue.assignees.length > 0 && !inReview.has(issue.number),
  );
  return claimed.flatMap((issue) => {
    const comments = allComments(issue.number, read);
    const claim = comments.findLast((c) => TRUSTED.has(c.author_association) && CLAIM.test(c.body));
    const login = claim ? CLAIM.exec(claim.body)[1] : null;
    if (!issue.assignees.some((assignee) => assignee.login === login)) return [];
    return [{ issue: issue.number, login, claimedAt: claim.created_at, comments }];
  });
}

/** autopilot-ticket runs that haven't ended. Dispatcher runs hold no claim, so they never count. */
const liveRuns = (read) => LIVE.flatMap((status) => runsOf(read, `${TICKET_RUNS}?status=${status}&per_page=100`));

/** The latest ended autopilot-ticket run that started before the claim and isn't named for another issue. */
function endedRunOf(endedRuns, claim) {
  return endedRuns
    .filter((run) => run.created_at <= claim.claimedAt)
    .filter((run) => [undefined, String(claim.issue)].includes(issueInTitle(run)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

/**
 * Claims with no live run, each with its ended run classified. A live run that names no issue (one started before
 * autopilot-ticket had its run-name) could hold any claim, so then none is stale. A run that succeeded published its
 * PR; its claim stays until the merge closes the Ticket.
 */
function staleClaims(read, { now, pulls }) {
  const claims = autopilotClaims(read, pulls);
  if (claims.length === 0) return [];
  const live = liveRuns(read);
  if (live.some((run) => issueInTitle(run) === undefined)) return [];
  const stale = claims.filter((claim) => !live.some((run) => issueInTitle(run) === String(claim.issue)));
  if (stale.length === 0) return [];
  const ended = runsOf(read, `${TICKET_RUNS}?status=completed&per_page=30`);
  return stale.flatMap((claim) => {
    const run = endedRunOf(ended, claim);
    if (run?.conclusion === "success") return [];
    const { comments, ...rest } = claim;
    // No run left to read means the runner went before GitHub recorded anything: infrastructure.
    const classified = run
      ? classifyRun(read, { runId: run.id, issue: claim.issue, comments, now })
      : { verdict: "infra", reason: "no-run", url: null, ...backoff(comments, now) };
    return [{ ...rest, run: run?.id ?? null, comments, classified }];
  });
}

/** Green-since time of a commit's checks, or null when any check isn't green. */
function greenSince(read, sha) {
  const path = `commits/${sha}/check-runs?per_page=100`;
  const listing = ok(read(path), path);
  const runs = listing.check_runs;
  const isGreen =
    runs.length > 0 &&
    listing.total_count === runs.length &&
    runs.every((run) => run.status === "completed" && GREEN.has(run.conclusion));
  return isGreen
    ? runs
        .map((run) => run.completed_at)
        .sort()
        .at(-1)
    : null;
}

/**
 * Open autopilot PRs that are behind or conflicting, with how long their checks have been green. A draft (stepped
 * aside) or a PR whose issue is with a person is theirs to handle.
 */
function stuckPulls(read, { pulls, withPerson }) {
  const candidates = pulls.filter(
    (pull) =>
      pull.user.type === "Bot" &&
      !pull.draft &&
      branchIssue(pull) &&
      !isLabelled(pull, "ready-for-human") &&
      !withPerson.has(branchIssue(pull)),
  );
  return candidates.flatMap((pull) => {
    const detail = ok(read(`pulls/${pull.number}`), `pulls/${pull.number}`);
    if (!STUCK.has(detail.mergeable_state)) return [];
    const issue = branchIssue(pull);
    const since = greenSince(read, pull.head.sha);
    return [{ pr: pull.number, issue, branch: pull.head.ref, state: detail.mergeable_state, greenSince: since }];
  });
}

/** Whether a bug with this title was closed after `since`: someone already dealt with that run. */
function isClosedSince(read, { title, since }) {
  const closed = allPages(read, `issues?state=closed&labels=bug&since=${since}&per_page=100`);
  return closed.some((issue) => issue.title === title && issue.closed_at > since);
}

/** Integration branches whose latest `required` push run failed, with its failed jobs and any open red bug. */
function redBranches(read) {
  const runs = runsOf(read, "actions/workflows/required.yml/runs?event=push&per_page=30");
  const latest = new Map();
  for (const run of runs) {
    if (run.head_branch.startsWith("milestone/") && !latest.has(run.head_branch)) latest.set(run.head_branch, run);
  }
  const red = [...latest.values()].filter((run) => run.conclusion === "failure");
  if (red.length === 0) return [];
  const milestones = allPages(read, "milestones?state=open&per_page=100");
  const bugs = allPages(read, "issues?state=open&labels=bug&per_page=100");
  return red.flatMap((run) => {
    const title = `Integration branch ${run.head_branch} is red`;
    const bug = bugs.find((issue) => issue.title === title);
    if (!bug && isClosedSince(read, { title, since: run.created_at })) return [];
    const jobs = allPages(read, `actions/runs/${run.id}/jobs?per_page=100`, (body) => body.jobs);
    return {
      branch: run.head_branch,
      run: run.id,
      url: run.html_url,
      failed: jobs.filter((job) => job.conclusion === "failure").map((job) => job.name),
      milestone: milestones.find((m) => integrationBranch(m.title) === run.head_branch)?.number ?? null,
      bug: bug ? { number: bug.number, body: bug.body ?? "" } : null,
    };
  });
}

/**
 * The `main` commit the last merged sync PR into `base` carried, or null when none has merged. A sync branch is named
 * for it (`sync/main-<sha7>`); its head commit may not have it as a parent (one built by hand, or a merge whose first
 * parent is the integration branch), so the name, not the head, says which main commit was synced.
 */
function lastSyncedSha(read, { base }) {
  const path = `pulls?state=closed&base=${base}&per_page=100`;
  const merged = ok(read(path), path).filter((pull) => pull.merged_at && isSyncHead(pull));
  const last = merged.sort((a, b) => b.merged_at.localeCompare(a.merged_at))[0];
  if (!last) return null;
  if (last.head.ref === "main") return last.head.sha;
  const commit = `commits/${last.head.ref.slice(SYNC_BRANCH.length)}`;
  return ok(read(commit), commit).sha;
}

/**
 * The open sync PR into the current milestone's integration branch, else how many commits main has that the last
 * sync didn't carry. Sync PRs squash, so the base never contains main's own commits: counting from the base would
 * reopen a sync after every merge. With no merged sync yet, it counts from the base.
 */
function syncState(read, { specs, pulls }) {
  const base = integrationBranch(specs[0]?.milestone.title);
  if (!base) return null;
  const open = pulls.find((pull) => isSyncHead(pull) && pull.base.ref === base);
  if (open) {
    const detail = ok(read(`pulls/${open.number}`), `pulls/${open.number}`);
    const pr = {
      number: detail.number,
      state: detail.mergeable_state,
      isFlagged: isLabelled(detail, "ready-for-human"),
    };
    return { base, aheadBy: null, pr };
  }
  const lastSynced = lastSyncedSha(read, { base });
  const path = `compare/${lastSynced ?? base}...main`;
  const compare = read(path);
  if (compare.status === 404) return null;
  return { base, aheadBy: ok(compare, path).ahead_by, lastSynced, pr: null };
}

/** The last time `ready-for-human` was put on an issue. */
function labelledAt(read, number) {
  const events = allPages(read, `issues/${number}/events?per_page=100`);
  return events.findLast((e) => e.event === "labeled" && e.label?.name === "ready-for-human")?.created_at ?? null;
}

/** Whether the autopilot deferred the issue after `since` (the label that made it due). */
const isDeferredSince = (read, { number, since }) =>
  allComments(number, read).some(
    (c) => TRUSTED.has(c.author_association) && c.body.includes(DEFERRED_MARKER) && c.created_at > since,
  );

/**
 * Tickets that have had `ready-for-human` for longer than the deferral wait, and weren't deferred since, with where
 * they move to.
 */
function dueDeferrals(read, { specs, now, deferAfterHours, withPerson }) {
  const waiting = withPerson.filter((issue) => isLabelled(issue, "ticket"));
  return waiting.flatMap((ticket) => {
    const since = labelledAt(read, ticket.number);
    if (!since || now.getTime() - new Date(since).getTime() <= deferAfterHours * HOUR_MS) return [];
    if (isDeferredSince(read, { number: ticket.number, since })) return [];
    const parent = read(`issues/${ticket.number}/parent`);
    if (parent.status !== 200) return [];
    const next = specs.find((spec) => spec.milestone.number > parent.body.milestone.number);
    if (!next) return [];
    const siblings = allPages(read, `issues/${parent.body.number}/sub_issues?per_page=100`).map((i) => i.number);
    const blocking = allPages(read, `issues/${ticket.number}/dependencies/blocking?per_page=100`).filter(
      (issue) => issue.state === "open" && siblings.includes(issue.number),
    );
    const first = allPages(read, `issues/${next.number}/sub_issues?per_page=100`)[0] ?? null;
    return [{ ticket, since, from: parent.body, to: next, firstId: first?.id ?? null, blocking }];
  });
}

/** Infra markers written in the last hour, across all issues. */
function recentInfra(read, now) {
  const since = new Date(now.getTime() - HOUR_MS).toISOString();
  const comments = allPages(read, `issues/comments?since=${since}&per_page=100`);
  return comments.filter((c) => TRUSTED.has(c.author_association) && c.created_at >= since && INFRA_MARKER.test(c.body))
    .length;
}

/** Everything the sweep plans from. */
export function readSweepState(read, { now, deferAfterHours }) {
  const specs = specsOf(read);
  const pulls = allPages(read, "pulls?state=open&per_page=100");
  const withPerson = allPages(read, "issues?state=open&labels=ready-for-human&per_page=100").filter(
    (issue) => !issue.pull_request,
  );
  return {
    specs,
    claims: staleClaims(read, { now, pulls }),
    pulls: stuckPulls(read, { pulls, withPerson: new Set(withPerson.map((issue) => issue.number)) }),
    red: redBranches(read),
    sync: syncState(read, { specs, pulls }),
    deferrals: dueDeferrals(read, { specs, now, deferAfterHours, withPerson }),
    recentInfra: recentInfra(read, now),
  };
}
