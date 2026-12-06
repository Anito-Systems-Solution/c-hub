# Working on Tickets

The Ticket loop: how a session picks up, builds and finishes one Ticket. GitHub is the only status record; nothing about status lives in files, chat or memory. How milestones finish and how the autopilot runs the same loop unattended is in `docs/agents/autopilot.md`; you don't need it for a Ticket.

A Ticket is an issue labelled `ticket`, a sub-issue of its milestone's Spec, with native blocked-by links. Done means merged into the milestone's integration branch (M0's attended Tickets and machinery: into `main`) with CI green, and closed with a completion comment.

## The scripts

Use these, never hand-written `gh` queries for the same job.

| Script | What it does |
|---|---|
| `scripts/next-ticket.sh` | the next Ticket (earliest open milestone, open, unassigned, not `ready-for-human`, no open blockers), then its map component |
| `scripts/claim-ticket.sh <n>` | refuses if assigned or blocked; else assigns you, adds `in-progress`, comments the branch, re-reads to catch a race |
| `scripts/close-ticket.sh <n> <commit> <summary-file>` | refuses unless every workflow's latest run on that commit is green; posts the completion comment with the CI link and the session's metrics record, removes `in-progress`, closes |
| `pnpm map --ticket <n>` | the Ticket's component in the system map: its Tickets, dependencies and code paths |
| `scripts/dev-status.sh` | done/total per milestone and who's on what |

## The loop

1. **Pick:** `scripts/next-ticket.sh`. Never start a Ticket it didn't return, unless a person names it.
2. **Claim:** `scripts/claim-ticket.sh <n>` is your first write. If it refuses, pick again.
3. **Branch:** `ticket/<n>-<slug>` from the integration branch `milestone/<Mx>-<slug>`. M0's attended Tickets branch from `main`.
4. **Build:** follow the Ticket body and `CODING_STANDARDS.md`, with `tdd` at the named seam. Read only what the Ticket lists; put wide searches in an `explorer` sub-agent (`.claude/agents/`). Touch only what the Ticket lists. The session cap is about 150k tokens: the context meter tells you when to hand off (`docs/agents/sessions.md`). A Ticket that won't fit is split, not squeezed.
5. **Out-of-scope discovery:** a real breakage (red CI on `main` or an integration branch, a crash, wrong behaviour a user or test can see) becomes a new `bug` issue labelled `needs-triage` that says `Found while working on #<n>`. Anything else is one line on the parking issue #268 (ADR 0031): `gh issue comment 268 --body "- [ ] <finding> (found while working on #<n>)"`. Then carry on. Never widen the Ticket.
6. **Stuck:** comment what blocks you, swap `in-progress` for `ready-for-human`, and unassign yourself. Never leave a Ticket silently claimed. Something only the owner can do (a secret, an outside account, an approval) is stuck too: say exactly what's needed. That label is the only way to reach the owner.
7. **Retro:** run `/retro` on your own session. Post its findings as a comment on the Ticket, and each finding worth keeping as one line on #268: `gh issue comment 268 --body "- [ ] <finding> (retro of #<n>)"`. Only a real breakage becomes a `bug` issue. Never fold retro changes into the Ticket's PR.
8. **Finish:** meet the definition of done (`CODING_STANDARDS.md` §6). Check the title with `pnpm check:pr-title "<title>"`, open the PR, watch it and end your turn; never poll CI. Merge when every check is green, then run `scripts/close-ticket.sh`. The summary file says:
   - what was built, in one paragraph
   - the commit SHA it merged as
   - the acceptance scenario IDs that now pass
   - docs updated (GLOSSARY, ADR, LIFTED.md)
   - bug issues filed and lines added to #268
   - **Decided without asking:** what you chose alone, within the decision limits in `delegation.md` (`close-ticket.sh` adds "none listed" when the line is missing)
9. **Chain:** never wait for or ask the owner; every decision is already in the Spec, the Tickets, `GLOSSARY.md` and `docs/adr/`. After closing (or handing off a stuck Ticket), run `scripts/next-ticket.sh`. If it returns a Ticket, call `t3_thread_launch` with this project and the prompt: "Work on the next chub Ticket in Anito-Systems-Solution/c-hub. Read docs/agents/working-on-tickets.md and follow its loop from step 1. Stay under 150k tokens." Then stop. The chain ends when the script returns nothing, or once the autopilot is live and picks every Ticket.
10. **Abandoned claims:** a claimed Ticket with no commits or comments for 24 hours may be reclaimed by a person: comment, unassign, and it goes back to the frontier. The autopilot's sweep does the same for its own claims.

A closed Ticket means merged into the integration branch, not on `main`; its Spec stays open until the milestone is released.

## For people

- **Done:** closed issues per Milestone, or `scripts/dev-status.sh`.
- **Now:** open issues labelled `in-progress`.
- **Next:** `scripts/next-ticket.sh`.
- **History:** `CHANGELOG.md` and the GitHub Releases.
