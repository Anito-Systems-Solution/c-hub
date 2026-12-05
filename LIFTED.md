# Lifted code

Every piece of code chub lifts from another project, so a diff against upstream stays readable and every licence is honoured (ADR 0001, ADR 0025). `CODING_STANDARDS.md` §5 says how lifted code is treated.

## Lifted files

One row per file under a `lifted/` folder. Each file starts with a header carrying the same five values.

| chub path | lifted-from | lifted-path | lifted-commit | lifted-licence | lifted-mode | chub edits |
|---|---|---|---|---|---|---|

## Vendored packs

Whole folders copied verbatim, never edited.

| Folder | Upstream | Upstream folders | Commit | Licence | Licence file | chub edits |
|---|---|---|---|---|---|---|
| `.agents/skills/` | https://github.com/mattpocock/skills | `skills/engineering/*` except `ask-matt` and `wizard`; `skills/productivity/{grilling,grill-me,handoff,writing-for-agents}` | `5da0a4333732cf4228a9a8cdb3559d0032ae96ef` | MIT | `.agents/skills/*/LICENSE` | chub edits: none |
