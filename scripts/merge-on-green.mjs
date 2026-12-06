#!/usr/bin/env node
// Merge on green (ADR 0013): no PR to main ever waits silently. For every open PR it decides one step:
//   merge     every PR workflow ran on the head commit, all green, and the branch is up to date → squash merge
//   update    the branch is behind main, or a PR workflow never ran on it → update the branch, which reruns CI
//   rerun     a check failed for the first time → rerun the failed jobs once, to absorb flakes
//   escalate  a check failed twice, a conflict, or a one-way door → label `ready-for-human`, comment once, notify
//   wait      checks are still running
// It never checks out or runs PR code. Usage: node scripts/merge-on-green.mjs [--dry-run]
//   node scripts/merge-on-green.mjs decide      reads decide()'s input as JSON on stdin, prints the decision (tests)
//   node scripts/merge-on-green.mjs workflows   prints the required workflow names (tests)
//   GH_TOKEN   reads, labels, comments and reruns (the workflow's GITHUB_TOKEN)
//   APP_TOKEN  merges and branch updates, as the autopilot App, so the push to main triggers CI and release-please
//   OWNER      the login to notify on escalation (repo variable AUTOPILOT_OWNER)
//   RELEASES_ENABLED  "true" lets it merge Release PRs (repo variable CHUB_RELEASES_ENABLED); otherwise it leaves them
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { log } from "./log.mjs";

const HUMAN_LABEL = "ready-for-human";
const RELEASE_LABEL = "autorelease: pending";
const GREEN = new Set(["SUCCESS", "SKIPPED", "NEUTRAL"]);

/** Whether a workflow checks open PRs: one that only wakes on `pull_request: closed` (the dispatcher) never does. */
function checksPullRequests(on) {
  if (!("pull_request" in Object(on))) return false;
  const types = on.pull_request?.types;
  return !Array.isArray(types) || types.some((type) => type !== "closed");
}

/** Names of the workflows that check pull requests, read from the workflow files on main. */
function prWorkflows(dir, self = "merge-on-green") {
  return readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => parse(readFileSync(join(dir, file), "utf8")))
    .filter((workflow) => workflow?.name !== self && checksPullRequests(workflow?.on))
    .map((workflow) => workflow.name)
    .sort();
}

/** Keeps only the newest run of each check name, so a rerun's result replaces the first attempt. */
function latestChecks(checks) {
  const byName = new Map();
  for (const check of checks) {
    const seen = byName.get(check.name);
    if (!seen || (check.startedAt ?? "") > (seen.startedAt ?? "")) byName.set(check.name, check);
  }
  return [...byName.values()];
}

/** The steps that don't depend on checks: drafts, held Release PRs, one-way doors and conflicts. */
function hold(pr, releasesEnabled) {
  if (pr.isDraft) return { action: "skip", reason: "draft" };
  if (pr.labels.includes(RELEASE_LABEL) && !releasesEnabled) {
    return { action: "skip", reason: "releases are off until the app is built (CHUB_RELEASES_ENABLED)" };
  }
  if (pr.labels.includes("one-way-door")) {
    return { action: "escalate", reason: "one-way door: needs its automated gates before it merges (ADR 0013)" };
  }
  if (pr.mergeable === "CONFLICTING") return { action: "escalate", reason: "merge conflict with main" };
  return null;
}

/**
 * Decides the one step for a PR.
 * pr: { isDraft, mergeable, labels: string[] }, checks: latest check runs { name, workflowName, status, conclusion,
 * attempt }, workflows: required workflow names, behindBy: commits on main the branch lacks,
 * releasesEnabled: whether Release PRs may merge.
 */
function decide({ pr, checks, workflows, behindBy, releasesEnabled = false }) {
  const held = hold(pr, releasesEnabled);
  if (held) return held;
  if (behindBy > 0) return { action: "update", reason: `${behindBy} commit(s) behind main` };
  const ran = new Set(checks.map((check) => check.workflowName));
  const missing = workflows.filter((workflow) => !ran.has(workflow));
  if (missing.length > 0) return { action: "update", reason: `never ran: ${missing.join(", ")}` };
  if (checks.some((check) => check.status !== "COMPLETED")) return { action: "wait", reason: "checks running" };
  const failed = checks.filter((check) => !GREEN.has(check.conclusion));
  if (failed.length === 0) return { action: "merge", reason: "all checks green" };
  const names = failed.map((check) => check.name).join(", ");
  if (failed.every((check) => (check.attempt ?? 1) < 2)) return { action: "rerun", reason: `failed once: ${names}` };
  return { action: "escalate", reason: `failed after a rerun: ${names}` };
}

const repo = process.env.GITHUB_REPOSITORY;
const dryRun = process.argv.includes("--dry-run");

function gh(args, { token = process.env.GH_TOKEN, input } = {}) {
  return execFileSync("gh", args, { encoding: "utf8", input, env: { ...process.env, GH_TOKEN: token } });
}
const ghJson = (args, options) => JSON.parse(gh(args, options));

function act(args, options) {
  if (dryRun) return log.info("merge_on_green.dry_run", { args });
  gh(args, options);
}

/** The Actions run behind a check, read from its details URL, with its attempt number. */
function runOf(check) {
  const runId = /\/actions\/runs\/(\d+)/.exec(check.detailsUrl ?? "")?.[1];
  if (!runId) return { runId: null, attempt: 2 };
  return { runId, attempt: ghJson(["api", `repos/${repo}/actions/runs/${runId}`, "--jq", "{a:.run_attempt}"]).a };
}

// Labels go through REST: `gh pr edit` reads review requests' team and org fields, which need `read:org` (#279).
const labels = (number) => `repos/${repo}/issues/${number}/labels`;

function escalate(pr, reason, nextStep = "Fix it and push") {
  if (pr.labels.includes(HUMAN_LABEL)) return;
  const owner = process.env.OWNER ? `@${process.env.OWNER} ` : "";
  const body = `${owner}merge-on-green can't merge this PR on its own: ${reason}.\n\n${nextStep}; merge-on-green merges it as soon as every check is green, and removes \`${HUMAN_LABEL}\`.`;
  act(["api", "-X", "POST", labels(pr.number), "-f", `labels[]=${HUMAN_LABEL}`]);
  act(["pr", "comment", String(pr.number), "--repo", repo, "--body-file", "-"], { input: body });
}

// GitHub refuses an App token a commit that changes a workflow file unless the App has the `workflows` permission, and
// a branch update's merge commit does whenever it brings a change to `.github/workflows/` in from main (#238). That
// isn't an error in the sweep: like a conflict, only a person can update such a branch.
const WORKFLOW_REFUSAL = /refusing to allow a GitHub App to create or update workflow/;
const REFUSED_UPDATE = {
  reason:
    "GitHub won't let the autopilot App update this branch from `main`, because the update changes a workflow file",
  nextStep: 'Update the branch by hand with the "Update branch" button on this PR',
};

/** Updates the PR's branch from main: "updated", or "refused" when the update changes a workflow file. */
function updateBranch(pr) {
  const args = ["api", "-X", "PUT", `repos/${repo}/pulls/${pr.number}/update-branch`];
  try {
    act([...args, "-f", `expected_head_sha=${pr.headRefOid}`], { token: process.env.APP_TOKEN });
    return "updated";
  } catch (error) {
    const stderr = String(error.stderr ?? "");
    if (!WORKFLOW_REFUSAL.test(stderr)) throw error;
    log.warn("merge_on_green.update_refused", { pr: pr.number, error: stderr.trim() });
    return "refused";
  }
}

function step(pr, workflows) {
  const checks = latestChecks(
    (pr.statusCheckRollup ?? []).filter((check) => check.__typename === "CheckRun" && check.workflowName),
  ).map((check) =>
    GREEN.has(check.conclusion) || check.status !== "COMPLETED" ? check : { ...check, ...runOf(check) },
  );
  const behindBy = ghJson(["api", `repos/${repo}/compare/main...${pr.headRefOid}`, "--jq", "{b:.behind_by}"]).b;
  const releasesEnabled = process.env.RELEASES_ENABLED === "true";
  const decision = decide({ pr, checks, workflows, behindBy, releasesEnabled });
  log.info("merge_on_green.decided", { pr: pr.number, ...decision });
  const number = String(pr.number);
  if (decision.action === "merge") {
    const args = ["pr", "merge", number, "--repo", repo, "--squash", "--match-head-commit", pr.headRefOid];
    act(args, { token: process.env.APP_TOKEN });
  } else if (decision.action === "update") {
    if (updateBranch(pr) === "refused") return escalate(pr, REFUSED_UPDATE.reason, REFUSED_UPDATE.nextStep);
  } else if (decision.action === "rerun") {
    for (const runId of new Set(checks.filter((check) => check.runId && check.attempt < 2).map((c) => c.runId))) {
      act(["run", "rerun", runId, "--failed", "--repo", repo]);
    }
  } else if (decision.action === "escalate") return escalate(pr, decision.reason);
  // Only once the step has worked: if it throws, the label stays and the PR is still with a person.
  if (decision.action !== "skip" && pr.labels.includes(HUMAN_LABEL)) {
    act(["api", "-X", "DELETE", `${labels(number)}/${HUMAN_LABEL}`]);
  }
}

function main() {
  const workflows = prWorkflows(".github/workflows");
  const fields = "number,isDraft,mergeable,labels,headRefOid,statusCheckRollup";
  const prs = ghJson(["pr", "list", "--repo", repo, "--base", "main", "--state", "open", "--json", fields]);
  let failures = 0;
  for (const listed of prs) {
    const pr = { ...listed, labels: listed.labels.map((label) => label.name) };
    try {
      step(pr, workflows);
    } catch (error) {
      // One PR's error never stops the sweep; it surfaces on the PR so nobody has to read the logs.
      failures += 1;
      log.error("merge_on_green.failed", { pr: pr.number, error: String(error.stderr || error.message) });
      try {
        const first = String(error.stderr || error.message)
          .trim()
          .split("\n")[0];
        escalate(pr, `merge-on-green hit an error (${first})`);
      } catch (inner) {
        log.error("merge_on_green.escalate_failed", { pr: pr.number, error: String(inner.message) });
      }
    }
  }
  return failures === 0 ? 0 : 1;
}

function cli(command) {
  if (command === "decide") {
    const input = JSON.parse(readFileSync(0, "utf8"));
    console.log(JSON.stringify(decide({ ...input, checks: latestChecks(input.checks) })));
    return 0;
  }
  if (command === "workflows") {
    console.log(JSON.stringify(prWorkflows(".github/workflows")));
    return 0;
  }
  return main();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = cli(process.argv[2]);
