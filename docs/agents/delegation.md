# Delegation: briefs, reports and what you decide alone

A sub-agent costs its whole context. In the 2026-12-06 baseline (#297), resumes were 14% of sub-agent spend, one session spent $37.50 on 19 sub-agents re-reading the same issues, and 19 of 60 sub-agents cost more than doing the work inline. This page is the contract every session, skill and named agent (`.claude/agents/`) delegates by. ADR 0033 records why.

## When to delegate

Delegate only these three:

- **Wide search:** the answer means sweeping many files, folders or issues, and you need only the conclusion. Use `explorer`.
- **Fresh-context check or review:** a read that isn't anchored on yours. Use `checker` for a list of pass/fail items, `reviewer` for a change.
- **Independent parallel edits:** work that touches files no other running agent touches. Paperwork that needs care but not judgement goes to `clerk`; a `bug` goes to `bug-fixer`.

Everything else stays inline: a lookup whose target you know, a handful of tool calls, one file to read, an edit you could make in the time it takes to write the brief.

## The brief

Every brief has five parts, and nothing else:

1. **Goal:** one sentence on what done looks like.
2. **Paths:** the exact files, issues and commands to read. Name `docs/agents/map.json` entries or `file:line`, never "read the docs".
3. **Checks:** the commands that prove it, including one that must fail before the work and pass after it.
4. **Budget:** at most 20 turns. Over that, the agent stops and reports what it has.
5. **Out of bounds:** files it must not touch, and decisions it must hand back.

## The report

At most 12 lines: the result first, then `file:line` references, then the notes path. Every agent on a Ticket appends to one shared notes file, `$TMPDIR/ticket-<n>-notes.md`, so the next agent reads it instead of searching again.

## Limits

- **Never resume a sub-agent.** If its checks fail, start a fresh one whose brief is the original brief plus only the failed checks' output.
- **At most 2 rounds** per piece of work. After the second failure, do it inline or mark the Ticket stuck.
- **At most 4 agents in parallel,** and **one `checker` per wave**, after the wave finishes.
- **A worktree for anything that writes** (`isolation: "worktree"`). Read-only agents share the session's checkout.

## Decision limits

Decide alone, and list each one under **Decided without asking** in the Ticket's completion summary:

- the order of work inside a Ticket;
- a detail an ADR, `GLOSSARY.md`, the Spec or the Ticket already covers.

Never decide alone; comment exactly what's needed and add `ready-for-human` (`working-on-tickets.md`, step 6):

- architecture: a new module, seam, dependency or service, or a change to one an ADR describes;
- cost: anything that raises spend, such as a bigger model, a paid service or more CI minutes;
- permissions: tokens, secrets, rulesets, `.claude/settings.json` allow or deny rules;
- data deletion: dropping a table, column, branch, issue or anyone's files.
