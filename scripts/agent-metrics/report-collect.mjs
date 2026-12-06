// The scorecard's facts, read from GitHub (#301, plan #297). Every fact carries `at`, an ISO time, so report.mjs can
// split one read into weeks. GitHub stays the only store: autopilot artifacts, `<!-- agent-metrics -->` comments,
// merged PRs, required.yml runs, attempt markers, `bug` issues and #268's list.
import { join } from "node:path";
import { allComments, allPages, log, ok } from "../autopilot-github.mjs";
import { backfillFrom, downloadArtifact } from "./backfill.mjs";
import { parseComment } from "./post.mjs";
import { contextEstimate } from "./record.mjs";

export const PARKING_ISSUE = 268;
const MARKER = /^<!-- autopilot:attempt (failed|conflict|infra[^>]*) -->/;
const day = (iso) => iso.slice(0, 10);
const runsIn = (read, workflow, { since, until, event }) =>
  allPages(
    read,
    `actions/workflows/${workflow}/runs?created=${day(since)}..${day(until)}${event ? `&event=${event}` : ""}&per_page=100`,
    (b) => b.workflow_runs,
  );

/** Autopilot build runs with their records: cost.json, or the transcript for runs from before the full record. */
function autopilotRuns(read, { since, until, repo, cacheDir }) {
  const runs = runsIn(read, "autopilot-ticket.yml", { since, until });
  for (const run of runs) {
    const artifacts = ok(read(`actions/runs/${run.id}/artifacts?per_page=100`), "artifacts").artifacts;
    for (const artifact of artifacts.filter((a) => !a.expired && /^(session-\d+|autopilot-cost)$/.test(a.name)))
      downloadArtifact(repo, artifact.id, join(cacheDir, `${artifact.name}@${run.id}`));
  }
  const records = new Map(backfillFrom(cacheDir).map((r) => [String(r.run_id), r]));
  return runs
    .filter((run) => records.has(String(run.id)))
    .map((run) => ({ ...records.get(String(run.id)), at: run.created_at }));
}

/** Attempt markers on the given issues: { issue, kind, reason, runId, at }. */
function attemptMarkers(read, issues) {
  return issues.flatMap((issue) =>
    allComments(issue, read)
      .filter((c) => MARKER.test(c.body))
      .map((c) => ({
        issue,
        kind: MARKER.exec(c.body)[1].split(" ")[0],
        reason: /^(?:Autopilot attempt failed|Reason): (.+)$/m.exec(c.body)?.[1].trim() ?? "no reason given",
        runId: /\/actions\/runs\/(\d+)/.exec(c.body)?.[1] ?? null,
        at: c.created_at,
      })),
  );
}

/**
 * A run is failed when its build step failed, when a failed or conflict marker names it, or when such a marker naming
 * no other build (autopilot-pr-failed.yml names its own run) comes after it and before the issue's next build.
 */
function markFailed(runs, markers) {
  const builds = new Set(runs.map((r) => String(r.run_id)));
  const failures = markers.filter((m) => m.kind !== "infra");
  return runs.map((run) => {
    const nextRun = runs.find((r) => r.issue === run.issue && r.at > run.at)?.at ?? "9999";
    const follows = (m) => m.issue === run.issue && m.at > run.at && m.at < nextRun && !builds.has(m.runId);
    const marker = failures.find((m) => m.runId === String(run.run_id)) ?? failures.find(follows);
    const stepFailed = run.outcome === "failure";
    const reason = marker?.reason ?? (stepFailed ? "build step failed" : null);
    return { ...run, failed: reason !== null, reason };
  });
}

/** A comment's record, or {} when it only mentions the marker (a doc example, a quoted template). */
function safeParse(body) {
  try {
    return parseComment(body) ?? {};
  } catch (error) {
    log.warn("agent_metrics.comment_unreadable", { error: { message: String(error.message ?? error) } });
    return {};
  }
}

/** Chat records posted on any issue in the window. */
function chatRecords(read, { since, until }) {
  return allPages(read, `issues/comments?since=${since}&per_page=100`)
    .filter((c) => c.created_at < until && c.body.includes("<!-- agent-metrics "))
    .map((c) => ({ ...safeParse(c.body), at: c.created_at }))
    .filter((r) => r.kind === "chat");
}

/** Merged PRs in the window and the issues they close (from "Closes #n" lines in the body). */
function mergedTickets(read, { since, until }) {
  const pulls = allPages(read, "pulls?state=closed&sort=updated&direction=desc&per_page=100").filter(
    (p) => p.merged_at && p.merged_at >= since && p.merged_at < until,
  );
  return pulls.flatMap((p) => closedIssues(p).map((issue) => ({ issue, pr: p.number, at: p.merged_at })));
}

/** The issues a PR closes: its "Closes #n" lines, or the number its branch starts with (`ticket/21-…`). */
function closedIssues(pull) {
  const named = [...(pull.body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?) #(\d+)/gi)].map((m) =>
    Number(m[1]),
  );
  const branch = /^[a-z]+\/(\d+)-/.exec(pull.head.ref)?.[1];
  if (named.length) return [...new Set(named)];
  return branch ? [Number(branch)] : [];
}

/** Hours from ready (created, or its last blocker closed) to first `in-progress` label; null if never labelled. */
function waitHours(read, issue) {
  const events = allPages(read, `issues/${issue.number}/timeline?per_page=100`);
  const started = events.find((e) => e.event === "labeled" && e.label?.name === "in-progress")?.created_at;
  if (!started) return null;
  const blockers = ok(read(`issues/${issue.number}/dependencies/blocked_by?per_page=100`), "blocked_by");
  const ready = [issue.created_at, ...blockers.map((b) => b.closed_at).filter(Boolean)].sort().at(-1);
  return Math.max(0, (Date.parse(started) - Date.parse(ready)) / 3_600_000);
}

function ticketFacts(read, merged, { runs, chats }) {
  return merged.map((m) => {
    const issue = ok(read(`issues/${m.issue}`), `issues/${m.issue}`);
    const by =
      [
        ["autopilot", runs],
        ["chat", chats],
      ].find(([, list]) => list.some((r) => r.issue === m.issue))?.[0] ?? "other";
    return {
      issue: m.issue,
      by,
      estimate: contextEstimate(issue.body ?? ""),
      waitHours: waitHours(read, issue),
      at: m.at,
    };
  });
}

/** required.yml runs on PRs: `first` when it's the first run of its branch in the read. */
function ciRuns(read, range) {
  const runs = runsIn(read, "required.yml", { ...range, event: "pull_request" }).sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  const seen = new Set();
  return runs
    .filter((r) => r.status === "completed")
    .map((r) => {
      const first = !seen.has(r.head_branch) && r.run_attempt === 1;
      seen.add(r.head_branch);
      const minutes = (Date.parse(r.updated_at) - Date.parse(r.run_started_at ?? r.created_at)) / 60_000;
      return { pr: r.pull_requests?.[0]?.number ?? null, first, conclusion: r.conclusion, minutes, at: r.created_at };
    });
}

/** The issue numbers a bug's body names (`#n`), so the model panel can tie a bug to the build it came from. */
const issueRefs = (body) => [...new Set([...(body ?? "").matchAll(/(?<![\w/])#(\d+)\b/g)].map((m) => Number(m[1])))];

/** #268's list right now: ticked and all items. */
export function parkingSnapshot(read) {
  const body = ok(read(`issues/${PARKING_ISSUE}`), "parking issue").body ?? "";
  return { done: (body.match(/^- \[x\]/gim) ?? []).length, total: (body.match(/^- \[[ x]\]/gim) ?? []).length };
}

/** Every fact from `since` to `until` (ISO times). `cacheDir` keeps downloaded artifacts between reads. */
export function collect(read, range) {
  const runs = autopilotRuns(read, range);
  const markers = attemptMarkers(read, [...new Set(runs.map((r) => r.issue))]);
  const marked = markFailed(runs, markers);
  const chats = chatRecords(read, range);
  const merged = mergedTickets(read, range);
  const mergedIssues = new Set(merged.map((m) => m.issue));
  const failedIssues = [...new Set(marked.filter((r) => r.failed).map((r) => r.issue))];
  const bugs = allPages(read, `issues?labels=bug&state=all&since=${range.since}&per_page=100`).filter(
    (i) => !i.pull_request && i.created_at >= range.since && i.created_at < range.until,
  );
  return {
    runs: marked,
    chats,
    tickets: ticketFacts(read, merged, { runs, chats }),
    retries: failedIssues.map((issue) => ({
      issue,
      merged: mergedIssues.has(issue),
      at: marked.find((r) => r.issue === issue).at,
    })),
    ci: ciRuns(read, range),
    infra: markers.filter((m) => m.kind === "infra" && m.at >= range.since),
    bugs: bugs.map((b) => ({ issue: b.number, at: b.created_at, refs: issueRefs(b.body) })),
    parking: parkingSnapshot(read),
  };
}
