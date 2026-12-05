# Autopilot recordings

Real responses from this repo (`Anito-Systems-Solution/c-hub`), recorded with `gh api` on 2026-12-05 and trimmed to the fields `scripts/autopilot.mjs` and `scripts/close-ticket.sh` read. Nothing in them is a token. Used by `tests/acceptance/M0/autopilot-build.test.ts`.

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
