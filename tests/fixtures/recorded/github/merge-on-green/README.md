# merge-on-green recordings

Real `gh` output from this repo (`Anito-Systems-Solution/c-hub`), recorded on 2026-12-05 and cut to the fields `scripts/merge-on-green.mjs` reads. Nothing in them is a token. Used by `tests/acceptance/M0/merge-on-green.test.ts`, which puts a fake `gh` on `PATH` that serves them.

**Format.** One JSON object. Its keys are `gh` command lines without `gh` (`*` matches anything); its values the output, a string printed as is or JSON printed compact. A value `{"exitCode": <n>, "stderr": "<text>"}` makes the command fail with that stderr.

| File | Recorded from | Edited |
|---|---|---|
| `update-refused.json` | merge-on-green run 47545011848 (#238): PRs #234 and #232 (`gh pr view --json headRefOid`), each 1 commit behind `main`, and the `update-branch` refusal for #234 as the run logged it | #232 made behind `main` (it was waiting on checks) so its update shows the sweep goes on; `statusCheckRollup` emptied (a PR behind `main` is updated before its checks are read); the label `api` calls and `pr comment` print nothing, as `gh` does |
| `update-refused-labelled.json` | the same | #234 given `ready-for-human`, as a later sweep sees it |
