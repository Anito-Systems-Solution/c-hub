// `sweep`: frees stuck work before every dispatcher selection, so no Ticket stays stuck and a hand-off never stops
// the line (ADR 0013, working-on-tickets.md §The autopilot). It reads the state (autopilot-sweep-read.mjs), plans
// with a pure function, and unless `--dry-run` carries the plan out (autopilot-sweep-actions.mjs). Actions:
//   release-claim       an autopilot claim with no live autopilot-ticket run, no open PR and no successful run: its
//                       ended run is classified and marked, the claim given back; a second real failure steps aside
//   update-branch       a green autopilot PR `behind` its base for over an hour
//   close-pr, mark-conflict   a green autopilot PR `dirty` for over an hour: closed, branch deleted, the Ticket marked
//                       `<!-- autopilot:attempt conflict -->` and released so it is rebuilt
//   file-red-bug        the latest `required` push run on a `milestone/**` branch failed: one `bug` issue
//   sync-pr             main has commits the last merged sync PR didn't carry (with none merged: commits the
//                       current milestone's integration branch lacks) and no sync PR is open. Its head merges main
//                       into the integration branch with the last synced main commit as the base (#273); a conflict
//                       still opens it, flagged `ready-for-human`
//   flag-sync-conflict  the open sync PR conflicts: `ready-for-human` and the owner @mentioned
//   defer               a Ticket `ready-for-human` for over AUTOPILOT_DEFER_AFTER_HOURS (default 24) moves, with the
//                       old Spec's open Tickets it blocks, to the top of the next Spec; its comment carries
//                       `<!-- autopilot:deferred -->`, so it isn't moved again until it is labelled again
// stdout `{"actions":[…],"paused":<bool>}`. `paused` is true when three infra markers were written in the last
// hour: the dispatcher then stops until its next scheduled run (autopilot.infra_backoff).
import { log, nowOf } from "./autopilot-github.mjs";
import { attemptState, ownerOf } from "./autopilot-attempts.mjs";
import { readSweepState, syncTitle } from "./autopilot-sweep-read.mjs";
import { executeSweep } from "./autopilot-sweep-actions.mjs";

const HOUR_MS = 3_600_000;
const DEFAULT_DEFER_AFTER_HOURS = 24;
const PAUSE_AFTER_INFRA = 3;

function claimAction(claim, owner) {
  const { classified } = claim;
  // This failure plus an earlier one is the second: the Ticket steps aside.
  const isStepAside = classified.verdict === "attempt" && attemptState(claim.comments).failures >= 1;
  return {
    type: "release-claim",
    issue: claim.issue,
    login: claim.login,
    run: claim.run,
    url: classified.url,
    verdict: classified.verdict,
    reason: classified.reason,
    ...(classified.next ? { next: classified.next } : {}),
    step_aside: isStepAside,
    notify: owner,
  };
}

function pullActions(pull, now) {
  if (!pull.greenSince || now.getTime() - new Date(pull.greenSince).getTime() <= HOUR_MS) return [];
  if (pull.state === "behind") return [{ type: "update-branch", pr: pull.pr, issue: pull.issue }];
  return [
    { type: "close-pr", pr: pull.pr, issue: pull.issue, branch: pull.branch },
    { type: "mark-conflict", issue: pull.issue, pr: pull.pr },
  ];
}

function redAction(red) {
  if (red.bug?.body.includes(red.url)) return [];
  return [
    {
      type: "file-red-bug",
      branch: red.branch,
      title: `Integration branch ${red.branch} is red`,
      labels: ["bug", "ready-for-agent"],
      milestone: red.milestone,
      run: red.run,
      url: red.url,
      failed: red.failed,
      issue: red.bug?.number ?? null,
    },
  ];
}

function syncActions(sync, owner) {
  if (!sync) return [];
  if (sync.pr) {
    const isConflicting = sync.pr.state === "dirty" && !sync.pr.isFlagged;
    return isConflicting ? [{ type: "flag-sync-conflict", pr: sync.pr.number, base: sync.base, notify: owner }] : [];
  }
  if (sync.aheadBy === 0) return [];
  return [
    {
      type: "sync-pr",
      from: "main",
      base: sync.base,
      title: syncTitle(sync.base),
      ahead_by: sync.aheadBy,
      last_synced: sync.lastSynced,
      auto_merge: true,
      notify: owner,
    },
  ];
}

function deferAction(deferral, owner) {
  return {
    type: "defer",
    issue: deferral.ticket.number,
    id: deferral.ticket.id,
    from: deferral.from.number,
    to: deferral.to.number,
    milestone: deferral.to.milestone.number,
    before_id: deferral.firstId,
    also: deferral.blocking.map((issue) => ({ issue: issue.number, id: issue.id })),
    labelled_at: deferral.since,
    notify: owner,
  };
}

/** The sweep's plan: what to do about each stuck thing, in a fixed order. */
function planSweep(state, { now, owner }) {
  return [
    ...state.claims.map((claim) => claimAction(claim, owner)),
    ...state.pulls.flatMap((pull) => pullActions(pull, now)),
    ...state.red.flatMap(redAction),
    ...syncActions(state.sync, owner),
    ...state.deferrals.map((deferral) => deferAction(deferral, owner)),
  ];
}

function deferAfterHours() {
  const text = process.env.AUTOPILOT_DEFER_AFTER_HOURS;
  if (text === undefined || text === "") return DEFAULT_DEFER_AFTER_HOURS;
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours < 0)
    throw new Error(`AUTOPILOT_DEFER_AFTER_HOURS must be a number, got ${text}`);
  return hours;
}

function logPlan(actions, { paused, recentInfra, isDryRun }) {
  log.info("autopilot.sweep", { dry_run: isDryRun, count: actions.length, actions, paused });
  for (const action of actions) {
    if (action.type === "defer") {
      const { issue, from, to, milestone, notify } = action;
      log.info("autopilot.deferred", { issue, from, to, milestone, notify, also: action.also.map((a) => a.issue) });
    }
    if (action.type === "sync-pr") log.info("autopilot.sync_opened", { base: action.base, ahead_by: action.ahead_by });
  }
  if (paused) log.warn("autopilot.infra_backoff", { pause: true, infra_last_hour: recentInfra });
}

export function sweep(options, read) {
  const now = nowOf(options);
  const isDryRun = options["dry-run"] === true;
  const state = readSweepState(read, { now, deferAfterHours: deferAfterHours() });
  const owner = state.specs[0] ? ownerOf(state.specs[0]) : process.env.AUTOPILOT_OWNER || null;
  const actions = planSweep(state, { now, owner });
  const paused = state.recentInfra >= PAUSE_AFTER_INFRA;
  logPlan(actions, { paused, recentInfra: state.recentInfra, isDryRun });
  const done = isDryRun ? actions : executeSweep(actions);
  console.log(JSON.stringify({ actions: done, paused }));
  return 0;
}
