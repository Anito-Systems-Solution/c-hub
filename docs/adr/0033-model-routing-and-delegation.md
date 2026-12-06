# Model routing and delegation: named agents on fixed models, one contract for every hand-off

The 2026-12-06 baseline (#297) showed sub-agents eating money without saving context: resumes were 14% of sub-agent spend, one session spent $37.50 on 19 sub-agents that re-read the same issues (one issue 31 times), and 19 of 60 sub-agents cost more than doing the work inline. Every sub-agent also ran on the session's own model, whatever the job. So **every hand-off goes to a named agent with a fixed model, under one written contract**:

- **Named agents on fixed models.** `.claude/agents/` holds the only sub-agent types sessions use, each with a fixed `model` and `tools` in its header, checked by `pnpm check:agents` (#306): `explorer` on Haiku for wide read-only search, `checker` and `clerk` on Sonnet for pass/fail lists and paperwork, `reviewer` and `bug-fixer` on Opus where judgement matters.
- **One delegation contract.** `docs/agents/delegation.md` says when to delegate (wide search, fresh-context review, independent parallel edits) and when not, what a brief holds (goal, paths, checks with one that must fail, at most 20 turns, out of bounds) and what a report holds (at most 12 lines plus a notes path, one shared notes file per Ticket).
- **Never resume.** A failed sub-agent is replaced by a fresh one that gets only the failed checks; at most 2 rounds, at most 4 agents in parallel, one checker per wave, a worktree for anything that writes.
- **Decision limits.** An agent decides alone only the order of work and details an ADR or the Spec already covers, and lists them as "Decided without asking" in the completion summary (`close-ticket.sh` adds the line when it's missing). Architecture, cost, permissions and data deletion go to a person with `ready-for-human`.

## Considered Options

- **Let each session pick a model per sub-agent:** rejected. Nothing checks the choice, and the baseline shows the default (the session's own model) wins every time.
- **Allow resumes for long sub-agents:** rejected. A resume re-sends the whole sub-agent context; a fresh agent with only the failed checks is smaller.

## Consequences

- The scorecard's Delegate stage should show 0 resumes from the week after this lands.
- **Sonnet versus Opus for autopilot builds (AE-12, #309), decided at the AE-13 review (#310) on 2026-12-06: builds stay on Opus.** The switch rule is Sonnet only if at least 30% cheaper per merged Ticket, within 10 points on first-try merges, and not higher on bugs. The test (`AUTOPILOT_MODEL_TEST=true`) was switched on the same day, so the 2026-W49 scorecard has no Sonnet builds yet (Opus: 29 builds, 17 merged, $3.71 per merged Ticket, 64.7% first try), and the rule cannot pass. The test keeps running. Once it has 20 Tickets, rerun the rule against the scorecard's model panel and update this line; that recheck is a line on #268.
