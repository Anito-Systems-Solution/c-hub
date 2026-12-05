# Autopilot recordings

Real responses from this repo (`Anito-Systems-Solution/c-hub`), recorded with `gh api` on 2026-12-05 and trimmed to the fields `scripts/autopilot.mjs` and `scripts/close-ticket.sh` read. Nothing in them is a token. Used by `tests/acceptance/M0/autopilot-build.test.ts` and `autopilot-loop.test.ts` (M0-15b's files below were recorded the same day and also cut to the fields `autopilot-caps.mjs`, `autopilot-select.mjs` and `autopilot-attempts.mjs` read; each issue `body` is cut to its `## Where the code goes` section).

**Format.** `autopilot.mjs --from <file>`: one JSON object keyed by the path after `repos/{owner}/{repo}/` (query string included), each value `{"status": <http status>, "body": <response body>}`. `close-ticket.sh` with `GH_RECORDING=<file>`: keys are `gh` command lines without `gh` (bash patterns allowed), values the command's output.

| File | Recorded from | Edited |
|---|---|---|
| `ticket-trusted.json` | `issues/14` (M0-04), `issues/14/parent` (the M0 Spec, #1, Milestone `M0 Foundations`), `issues/14/comments` | `author_association` `MEMBER` → `COLLABORATOR`; comment bodies cut to their first two paragraphs |
| `ticket-contributor-comment.json` | the same | the second comment's author made a `CONTRIBUTOR` with a hostile body |
| `bug-untrusted.json` | `issues/14` | made a `bug` (#57) opened by a `NONE` author |
| `checks-success.json` | `commits/b4975be…/check-runs` (PR #212's head), five of its checks, including a cancelled `pr-title` superseded by a green rerun | an `all-checks` run in progress added (that job doesn't exist yet) |
| `checks-pending.json`, `checks-failure.json` | the same | `test` set `in_progress`; `lint` set `failure` |
| `pulls-ticket.json` | `commits/e332dfe…/pulls` (PR #212) | head ref → `ticket/41-…` |
| `pulls-bug.json` | `commits/d4fa5cb…/pulls` (PR #205) | head ref → `bug/57-…` |
| `pulls-chore.json` | `commits/64830d7…/pulls` (PR #207) | head ref → `chore/x` |
| `enabled-true.json` | `actions/variables/CHUB_AUTOPILOT_ENABLED` | none |
| `enabled-false.json` | the same | `value` → `false` |
| `enabled-missing.json` | the 404 body for a variable that doesn't exist | none |
| `enabled-error.json` | the same endpoint | a 500 (can't be recorded on demand) |
| `close-ticket-green.json` | `gh run list --commit e332dfe…` (the `quality` and `test` runs) | the closer's own `autopilot-post-merge` run, `in_progress`, added (id 47529300001) |
| `close-ticket-failure.json` | the same | the `acceptance` run added with `failure` |
| `execution-result.json` | built by hand in the shape of a claude-code-action execution file: a JSON array of Agent SDK messages ending in a `result` with `total_cost_usd` | — |
| `execution-truncated.json` | the same, cut before the `result` message | — |
| `select-frontier.json` | `issues?state=open&labels=bug…` (#198, a bug without `ready-for-agent`), `issues?state=open&labels=spec…` (the 12 open Specs), `issues/1/sub_issues` (closed #10, #11; open #19 `ready-for-human`, #20, #21, #22 blocked, #29 claimed, #30 blocked), `issues/20/comments` (none) | a ready bug #219 added (a copy of #198 with `ready-for-agent`); #20 and #21 made unblocked (`blocked_by` 0); empty comment lists for #219 and #21 |
| `select-serialized.json` | the same Specs and sub-issues (#11, #20, #29, #30; #29 and #30 both name `scripts/autopilot.mjs`), `issues/20/comments` | #20 and #30 made unblocked, #29 released (unassigned, `in-progress` removed); the only bug is #57, opened by a `NONE` author; an empty comment list for #29 |
| `caps-run-cap.json` | `actions/workflows/autopilot-ticket.yml/runs?created=>=2026-12-05…` (4 runs today), `actions/artifacts?name=autopilot-cost…` and each artifact's `actions/artifacts/<id>/zip`, whose body is the zip's `cost.json` (4 today, 3.72 USD) | 36 runs added today (copies of the real ones with new ids and times), 40 in all |
| `caps-room.json` | the same | 34 runs added, 38 in all |
| `caps-spend-cap.json` | the same | the 4 runs as recorded; each of today's 4 costs set to 6.35 (25.40 USD); an artifact from 2026-12-04 (9.99 USD) added |
| `attempts-build.json` | `issues/20`, a claim comment from `issues/214/comments` | the claim's branch renamed for #20; an `infra next=…` marker and a first `conflict` marker added (neither is an attempt) |
| `attempts-retry.json` | `issues/214`, `issues/214/comments`: the autopilot's real claim and `<!-- autopilot:attempt failed -->` comments | only the first failed marker kept, with `PR: #215` added; an `infra` marker and a `NONE` author's failed marker added (neither counts) |
| `attempts-step-aside.json` | the same: two real failed markers | `PR: #215` added to both; the retro and completion comments left out |
| `classify-runs.json` | `actions/runs/<id>`, `…/jobs`, `…/artifacts` (a `session-<n>` artifact holding `claude-execution-output.json`), `check-runs/<job>/annotations` and `actions/jobs/<job>/logs` of autopilot-ticket runs 47535712817 and 47534509740 (#214); the execution file's real shape (`system` init, …, `result`) | five ended runs: 47540000001 (execution file ends `Claude AI usage limit reached`, `session-20`), 47540000002 (`API Error: 529 … overloaded_error`, `session-21`), 47540000003 (build `cancelled`, annotation "lost communication with the server", no artifacts), 47535712817 (build `failure`, log tail with a failing vitest test), 47540000005 (build `cancelled`, annotation "exceeded the maximum execution time of 60 minutes"); message contents and log lines rewritten to those cases; comments for #20 (a claim), #21 (none) and #19 (two earlier `infra` markers) |
| `attempts-infra.json` | `issues/20`, a claim comment from `issues/214/comments` | two `infra next=…` markers and no `failed` marker |
| `sweep-stuck.json` | the open Specs (#1, #2 kept), `issues/1/sub_issues`, `issues/2/sub_issues`, `issues/19/events`, `issues/19/parent`, `issues/19/dependencies/blocking`, `actions/workflows/required.yml/runs?event=push…` (failed run 47534531303 on `milestone/M0-foundations`) and its `jobs`, `pulls/220` (the autopilot App's PR) and its head's `check-runs`, `actions/workflows/autopilot-ticket.yml/runs?status=completed…`, `milestones` | #21 claimed by the machine user (`oryznai-ai`, autopilot claim comment) with no live run, its run 47534509740 `cancelled` with a "runner has received a shutdown signal" annotation; #29 claimed by a person (left alone); PR #220 reopened, `dirty`, its checks green since 14:29 (2 hours before `--now`); the later green `required` run on the integration branch left out; #19's `ready-for-human` label moved to 30 hours before `--now`; #19 blocks only #20 (#30, #108 left out); `compare` `ahead_by` 0; no bugs, no recent comments |
| `sweep-sync-needed.json` | `compare/milestone/M0-foundations...main` (`ahead_by` 2), the open Specs, the `required` push runs | `ahead_by` 3; no in-progress, `ready-for-human` or open PRs |
| `sweep-sync-open.json` | the same | an open sync PR #221 `Sync main into milestone/M0-foundations` (head `main`, opened by the App, `clean`) added, in the shape of PR #220 |
