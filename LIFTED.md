# Lifted code

Every piece of code chub lifts from another project, so a diff against upstream stays readable and every licence is honoured (ADR 0001, ADR 0025). `CODING_STANDARDS.md` §5 says how lifted code is treated.

`pnpm check:lifted` (`scripts/check-lifted.mjs`) runs in CI on every PR and fails when a header and its row disagree.

## Header format

The first comment block of every lifted file (`//` for TS/JS, `#` for Python and shell, `<!-- -->` for HTML):

```
lifted-from: https://github.com/haydenschmitty/floorplan
lifted-path: lib/routes.mjs
lifted-commit: 94f81b463b7617e06d873ac71323ce71644c8399
lifted-licence: MIT
lifted-mode: copy
```

- `lifted-commit` is the full 40-character SHA. `lifted-licence` is one of MIT, Apache-2.0, EPL-2.0, BSD-3-Clause or ISC.
- `lifted-mode` is `copy`, `edit` or `port`. A `port` (a rewrite in another language following the original) may live outside `lifted/` and still carries the header.
- Every file under a `lifted/` folder needs one, except the chub-written `lifted/<upstream>/index.ts` facade, `NOTICE` and licence files.
- Apache-2.0 code needs a `NOTICE` file in its `lifted/<upstream>/` folder.
- A pack's licence file may be a glob such as `.agents/skills/*/LICENSE`: every folder in the pack carries one.
- Any new upstream also needs a section in the root `NOTICE`, headed by its repo URL on the line above the closing `====` rule.

## Lifted files

One row per file with a header, carrying the same five values.

| chub path | lifted-from | lifted-path | lifted-commit | lifted-licence | lifted-mode | chub edits |
|---|---|---|---|---|---|---|

## Vendored packs

Whole folders copied verbatim, never edited.

| Folder | Upstream | Upstream folders | Commit | Licence | Licence file | chub edits |
|---|---|---|---|---|---|---|
| `.agents/skills/` | https://github.com/mattpocock/skills | `skills/engineering/*` except `ask-matt` and `wizard`; `skills/productivity/{grilling,grill-me,handoff,writing-for-agents}` | `5da0a4333732cf4228a9a8cdb3559d0032ae96ef` | MIT | `.agents/skills/*/LICENSE` | chub edits: none |
