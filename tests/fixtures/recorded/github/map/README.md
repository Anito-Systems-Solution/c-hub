# System map recordings

Real responses from this repo (`Anito-Systems-Solution/c-hub`), recorded with `gh api` on 2026-12-06 and trimmed to the fields `scripts/map-lib.mjs` reads: milestone titles; for issues `number`, `title`, `state`, label names, assignee logins and the milestone title; for sub-issues only `number`. Nothing in them is a token. Used by `tests/acceptance/M0/map.test.ts`, which edits a copy of the recording in each test to break one link.

**Format.** The same as the autopilot's (`map.mjs --from <file>`): one JSON object keyed by the path after `repos/{owner}/{repo}/` (query string included), each value `{"status": <http status>, "body": <response body>}`.

| File | Recorded from | Edited |
|---|---|---|
| `repo.json` | `milestones?state=all`, `issues?labels=spec&state=all`, `issues/<spec>/sub_issues` for each of the 12 Specs, `issues?labels=ticket&state=all` (two pages) | pull requests dropped from the listings |

Re-record when the map gains components or Tickets, so the test that runs the real map against it stays green.
