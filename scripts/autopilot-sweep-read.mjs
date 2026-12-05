// What the sweep reads before it plans (autopilot-sweep.mjs): stale claims (with their ended run classified), stuck
// autopilot PRs, red integration branches, main ahead of the current integration branch, Tickets due for deferral,
// and the recent infra markers. Each part reads only what its earlier answers make necessary.
import { allComments, allPages, integrationBranch, ok, TRUSTED } from "./autopilot-github.mjs";
import { backoff, classifyRun, INFRA_MARKER } from "./autopilot-classify.mjs";

const HOUR_MS = 3_600_000;
const SPECS = "issues?state=open&labels=spec&per_page=100";
const AUTOPILOT_WORKFLOWS = ["autopilot-ticket.yml", "autopilot.yml"];
const CLAIM = /^Claimed by @([\w-]+) \(autopilot\)/;
const AUTOPILOT_BRANCH = /^(?:ticket|bug)\/(\d+)-/;
const GREEN = new Set(["success", "skipped", "neutral"]);
const STUCK = new Set(["behind", "dirty"]);

const workflowOf = (run) => run.path?.split("/").at(-1);
const issueInTitle = (run) => /#(\d+)\b/.exec(run.display_title ?? "")?.[1];
const runsOf = (read, path) => ok(read(path), path).workflow_runs;
const isLabelled = (issue, name) => issue.labels.some((label) => label.name === name);

/** Open Specs in milestone order. */
function specsOf(read) {
  return allPages(read, SPECS)
    .filter((issue) => !issue.pull_request && issue.milestone)
    .sort((a, b) => a.milestone.number - b.milestone.number);
}

/** The autopilot's claims: in-progress issues whose latest autopilot claim comment names an assignee. */
function autopilotClaims(read) {
  const claimed = allPages(read, "issues?state=open&labels=in-progress&per_page=100").filter(
    (issue) => !issue.pull_request && issue.assignees.length > 0,
  );
  return claimed.flatMap((issue) => {
    const comments = allComments(issue.number, read);
    const claim = comments.findLast((c) => TRUSTED.has(c.author_association) && CLAIM.test(c.body));
    const login = claim ? CLAIM.exec(claim.body)[1] : null;
    if (!issue.assignees.some((assignee) => assignee.login === login)) return [];
    return [{ issue: issue.number, login, claimedAt: claim.created_at, comments }];
  });
}

/** Autopilot runs still queued or running, other than this dispatcher run. */
function liveRuns(read, selfRunId) {
  return ["in_progress", "queued"]
    .flatMap((status) => runsOf(read, `actions/runs?status=${status}&per_page=100`))
    .filter((run) => AUTOPILOT_WORKFLOWS.includes(workflowOf(run)) && String(run.id) !== String(selfRunId));
}

/** The latest ended autopilot run that started before the claim and isn't named for another issue. */
function endedRunOf(endedRuns, claim) {
  return endedRuns
    .filter((run) => run.created_at <= claim.claimedAt)
    .filter((run) => [undefined, String(claim.issue)].includes(issueInTitle(run)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

/**
 * Claims with no live run, each with its ended run classified. A live run that names no issue (a dispatcher's
 * matrix, an autopilot-ticket run without `#<n>` in its title) could hold any claim, so then none is stale.
 */
function staleClaims(read, { now, selfRunId }) {
  const claims = autopilotClaims(read);
  if (claims.length === 0) return [];
  const live = liveRuns(read, selfRunId);
  if (live.some((run) => issueInTitle(run) === undefined)) return [];
  const stale = claims.filter((claim) => !live.some((run) => issueInTitle(run) === String(claim.issue)));
  if (stale.length === 0) return [];
  const ended = AUTOPILOT_WORKFLOWS.flatMap((file) =>
    runsOf(read, `actions/workflows/${file}/runs?status=completed&per_page=30`),
  );
  return stale.map((claim) => {
    const run = endedRunOf(ended, claim);
    const { comments, ...rest } = claim;
    // No run left to read means the runner went before GitHub recorded anything: infrastructure.
    const classified = run
      ? classifyRun(read, { runId: run.id, issue: claim.issue, comments, now })
      : { verdict: "infra", reason: "no-run", url: null, ...backoff(comments, now) };
    return { ...rest, run: run?.id ?? null, comments, classified };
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

/** Open autopilot PRs that are behind or conflicting, with how long their checks have been green. */
function stuckPulls(read, pulls) {
  const candidates = pulls.filter((pull) => pull.user.type === "Bot" && AUTOPILOT_BRANCH.test(pull.head.ref));
  return candidates.flatMap((pull) => {
    const detail = ok(read(`pulls/${pull.number}`), `pulls/${pull.number}`);
    if (!STUCK.has(detail.mergeable_state)) return [];
    const issue = Number(AUTOPILOT_BRANCH.exec(pull.head.ref)[1]);
    const since = greenSince(read, pull.head.sha);
    return [{ pr: pull.number, issue, branch: pull.head.ref, state: detail.mergeable_state, greenSince: since }];
  });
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
  return red.map((run) => {
    const jobs = allPages(read, `actions/runs/${run.id}/jobs?per_page=100`, (body) => body.jobs);
    const title = `Integration branch ${run.head_branch} is red`;
    const bug = bugs.find((issue) => issue.title === title);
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

/** How far main is ahead of the current milestone's integration branch, and its open sync PR. */
function syncState(read, specs, pulls) {
  const base = integrationBranch(specs[0]?.milestone.title);
  if (!base) return null;
  const compare = read(`compare/${base}...main`);
  if (compare.status === 404) return null;
  const aheadBy = ok(compare, `compare/${base}...main`).ahead_by;
  const open = pulls.find((pull) => pull.title === `Sync main into ${base}` && pull.base.ref === base);
  const detail = open ? ok(read(`pulls/${open.number}`), `pulls/${open.number}`) : null;
  const pr = detail && {
    number: detail.number,
    state: detail.mergeable_state,
    isFlagged: isLabelled(detail, "ready-for-human"),
  };
  return { base, aheadBy, pr };
}

/** The last time `ready-for-human` was put on an issue. */
function labelledAt(read, number) {
  const events = allPages(read, `issues/${number}/events?per_page=100`);
  return events.findLast((e) => e.event === "labeled" && e.label?.name === "ready-for-human")?.created_at ?? null;
}

/** Tickets that have had `ready-for-human` for longer than the deferral wait, with where they move to. */
function dueDeferrals(read, { specs, now, deferAfterHours }) {
  const waiting = allPages(read, "issues?state=open&labels=ready-for-human&per_page=100").filter(
    (issue) => !issue.pull_request && isLabelled(issue, "ticket"),
  );
  return waiting.flatMap((ticket) => {
    const since = labelledAt(read, ticket.number);
    if (!since || now.getTime() - new Date(since).getTime() <= deferAfterHours * HOUR_MS) return [];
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
export function readSweepState(read, { now, selfRunId, deferAfterHours }) {
  const specs = specsOf(read);
  const pulls = allPages(read, "pulls?state=open&per_page=100");
  return {
    specs,
    claims: staleClaims(read, { now, selfRunId }),
    pulls: stuckPulls(read, pulls),
    red: redBranches(read),
    sync: syncState(read, specs, pulls),
    deferrals: dueDeferrals(read, { specs, now, deferAfterHours }),
    recentInfra: recentInfra(read, now),
  };
}
