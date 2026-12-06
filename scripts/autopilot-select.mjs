// `select`: what the dispatcher builds next (ADR 0013, ADR 0031, docs/agents/autopilot.md).
// A red integration branch's bug first (it blocks its milestone), then the frontier Tickets of the earliest open Spec
// that still has open sub-issues, in sub-issue order, then the other ready bugs (oldest first) in the slots left. Comments (attempt markers) are read only for items that pass every other check.
import { allComments, allPages, log, nowOf, TRUSTED, whereTheCodeGoes } from "./autopilot-github.mjs";
import { attemptState } from "./autopilot-attempts.mjs";

const BUGS = "issues?state=open&labels=bug&sort=created&direction=asc&per_page=100";
const SPECS = "issues?state=open&labels=spec&per_page=100";
// Tickets that edit the shared autopilot script are built one at a time, so they never conflict with each other.
const AUTOPILOT_FILE = /scripts\/autopilot(?:-[\w-]+|-\*)?\.mjs/;
const RED_BRANCH = /^Integration branch \S+ is red$/;

const isLabelled = (issue, name) => issue.labels.some((label) => label.name === name);
const namesAutopilot = (issue) => AUTOPILOT_FILE.test(whereTheCodeGoes(issue.body));
const isRedBranchBug = (issue) => isLabelled(issue, "ready-for-agent") && RED_BRANCH.test(issue.title);

/** The earliest open Spec (by milestone) that still has open sub-issues, and those sub-issues. */
export function frontier(read) {
  const specs = allPages(read, SPECS)
    .filter((issue) => !issue.pull_request)
    .sort((a, b) => (a.milestone?.number ?? 9999) - (b.milestone?.number ?? 9999));
  for (const spec of specs) {
    const subIssues = allPages(read, `issues/${spec.number}/sub_issues?per_page=100`);
    const open = subIssues.filter((issue) => issue.state === "open");
    if (open.length > 0) return { spec, tickets: open };
  }
  return { spec: null, tickets: [] };
}

/**
 * Red-branch bugs, the frontier's Tickets, then the other bugs, each with its kind and milestone (a bug without one:
 * the current one).
 */
function candidatesOf(read) {
  const bugs = allPages(read, BUGS).filter((issue) => !issue.pull_request);
  const { spec, tickets } = frontier(read);
  const current = spec?.milestone?.title ?? null;
  const seen = new Set(bugs.map((issue) => issue.number));
  const candidate = (kind) => (issue) => ({ issue, kind, milestone: issue.milestone?.title ?? current });
  return {
    spec,
    candidates: [
      ...bugs.filter(isRedBranchBug).map(candidate("bug")),
      ...tickets.filter((issue) => !seen.has(issue.number)).map(candidate("ticket")),
      ...bugs.filter((issue) => !isRedBranchBug(issue)).map(candidate("bug")),
    ],
  };
}

/** The checks that need no comments, in the order their reasons are reported. */
const STANDING_CHECKS = [
  ["not-ready", ({ issue, kind }) => kind === "bug" && !isLabelled(issue, "ready-for-agent")],
  ["ready-for-human", ({ issue }) => isLabelled(issue, "ready-for-human")],
  ["assigned", ({ issue }) => issue.assignees.length > 0],
  ["blocked", ({ issue }) => (issue.issue_dependencies_summary?.blocked_by ?? 0) > 0],
  ["untrusted-author", ({ issue }) => !TRUSTED.has(issue.author_association)],
  ["integration-red", ({ issue, milestone }, red) => red.has(milestone) && !isRedBranchBug(issue)],
];
const standingSkip = (candidate, redMilestones) =>
  STANDING_CHECKS.find(([, isSkipped]) => isSkipped(candidate, redMilestones))?.[0] ?? null;

export const OPUS = "claude-opus-5-5";
export const SONNET = "claude-sonnet-5-5";

/**
 * The model that builds a candidate (AE-12, #309). Opus, unless the repo variable AUTOPILOT_MODEL_TEST is "true":
 * then frontier Tickets alternate by number, odd on Sonnet and even on Opus. Parity keeps a retry on its first
 * attempt's model and needs no stored state. Bugs stay on Opus, so the test compares Tickets with Tickets.
 */
export function modelOf(candidate, isTestOn) {
  if (!isTestOn || candidate.kind !== "ticket") return OPUS;
  return candidate.issue.number % 2 === 1 ? SONNET : OPUS;
}

/** A matrix item for autopilot-ticket.yml: a retry continues the failed attempt's PR at high effort. */
function itemOf(candidate, state, isModelTest) {
  const isRetry = state.next === "retry";
  const item = { issue: candidate.issue.number, kind: candidate.kind, next: state.next };
  const effort = isRetry ? "high" : "medium";
  return { ...item, pr: isRetry ? state.pr : null, effort, model: modelOf(candidate, isModelTest) };
}

/** Selects or skips one candidate; `pass` carries what earlier decisions settled. */
function decide(candidate, pass) {
  const reason = standingSkip(candidate, pass.redMilestones);
  if (reason) return { reason };
  if (pass.items.length >= pass.max) return { reason: "max-reached" };
  const isSerialized = namesAutopilot(candidate.issue);
  if (isSerialized && pass.isAutopilotTaken) return { reason: "serialized-autopilot" };
  const state = attemptState(allComments(candidate.issue.number, pass.read));
  if (state.infraNext && new Date(state.infraNext) > pass.now) return { reason: "infra-backoff" };
  if (state.next === "step-aside") return { reason: "step-aside" };
  if (isSerialized) pass.isAutopilotTaken = true;
  return { item: itemOf(candidate, state, pass.isModelTest) };
}

function maxOf(options) {
  const max = Number(options.max);
  if (!Number.isInteger(max) || max < 0) throw new Error("--max <n> is required");
  return max;
}

export function select(options, read) {
  const isModelTest = process.env.AUTOPILOT_MODEL_TEST === "true";
  const pass = { read, max: maxOf(options), now: nowOf(options), items: [], isModelTest };
  const { spec, candidates } = candidatesOf(read);
  const open = candidates.map((candidate) => candidate.issue);
  pass.redMilestones = new Set(candidates.filter((c) => isRedBranchBug(c.issue)).map((c) => c.milestone));
  // An autopilot-script Ticket already claimed holds the one slot.
  pass.isAutopilotTaken = open.some((issue) => issue.assignees.length > 0 && namesAutopilot(issue));
  const skipped = [];
  for (const candidate of candidates) {
    const { item, reason } = decide(candidate, pass);
    if (item) pass.items.push(item);
    else skipped.push({ issue: candidate.issue.number, reason });
  }
  log.info("autopilot.selected", {
    spec: spec?.number ?? null,
    model_test: isModelTest,
    count: pass.items.length,
    items: pass.items,
    skipped,
  });
  console.log(JSON.stringify(pass.items));
  return 0;
}
