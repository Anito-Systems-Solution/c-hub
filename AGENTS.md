# Working on chub

Read before starting any Ticket:

1. `GLOSSARY.md`: the domain language. Use these words in code, issues and PRs.
2. `docs/agents/architecture.md`: modules, contracts (test seams) and tech choices.
3. `docs/agents/engineering-rules.md`: the rules every change follows, and the definition of done.
4. `docs/agents/folder-structure.md`: where every file goes. Run `pnpm layout` to see the allowed tree, and `pnpm new <kind>` to create files in the right place. CI rejects files anywhere else.
5. `docs/agents/working-on-tickets.md`: how to pick, claim, finish and close a Ticket. Always start with `scripts/next-ticket.sh` and `scripts/claim-ticket.sh`.
6. `docs/agents/verification.md`: how "done" is proven (scenarios on the real system, no mocks) and how to log and handle errors. Never report work as working without a green CI run.
7. `docs/adr/`: decisions already made. Don't reopen them inside a Ticket. Propose a new ADR instead.

Workflow: Matt Pocock's engineering skills. Each milestone is one Spec issue with Tickets as sub-issues. Build with `/implement-spec`, where every Ticket uses `tdd`, and check with `/code-review`. Stay inside the Ticket. Anything else becomes a new issue.

Project Scripts: `scripts/dev-status.sh`, `next-ticket.sh`, `claim-ticket.sh`, `close-ticket.sh`, `verify-upstream-facts.mjs`.

Never edit `CHANGELOG.md` (release-please writes it). Never edit files under `reference/`. Lifted code goes in `lifted/` folders and is recorded in `LIFTED.md`.

## Agent skills

### Issue tracker

GitHub Issues in `anthonykewl20/c-hub`, with one Spec per milestone and Tickets as sub-issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The default five triage labels, plus `spec`, `ticket`, `in-progress` and `bug`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
