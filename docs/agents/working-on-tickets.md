# Working on Tickets

How every Agent and person picks up, works on and finishes work on chub, so anyone can see at any moment what's **done**, what's **in progress**, what's **left** and what's **next**.

Until M2 ships, the work list is plain GitHub, driven by the Project Scripts below. From M2 on, `chub` commands replace the scripts, and the rules stay the same.

## Where the status lives

GitHub is the only record. Nothing about status lives in files, chat or memory.

| Thing | On GitHub | Done means |
|---|---|---|
| Milestone | a GitHub **Milestone** (`M0 Foundations` … `M10 Playbook and Autopilot`) plus one **Spec** issue (label `spec`) | the milestone PR is merged to `main`, the release is cut, and the Spec is closed |
| Ticket | an issue (label `ticket`), a sub-issue of its Spec, with native **blocked-by** links | its work is merged into the milestone's integration branch with CI green, and the issue is closed with a completion comment |
| Overall | each Milestone's progress bar, and the `in-progress` label for what's happening now | — |

The repo belongs to a personal account, so GitHub issue types and org issue fields aren't available. The labels `spec` and `ticket` stand in for them.

## The scripts (Project Scripts in `scripts/`)

| Script | What it does |
|---|---|
| `scripts/dev-status.sh` | done/total per milestone, the current milestone's open Tickets with who's on them, and the next Ticket |
| `scripts/next-ticket.sh` | the next Ticket: in the earliest open milestone, open, unassigned, not `ready-for-human`, and with no open blockers, in Spec order |
| `scripts/claim-ticket.sh <n>` | refuses if the Ticket is assigned or blocked; otherwise assigns you, adds `in-progress`, comments who/what/branch, then re-reads to catch a race |
| `scripts/close-ticket.sh <n> <commit> <summary-file>` | refuses unless CI on that commit is green; posts the completion comment with the CI run link, removes `in-progress` and closes the Ticket |

Run these instead of hand-written `gh` queries, so every Agent reads status the same way.

## The Ticket lifecycle

1. **Pick:** `scripts/next-ticket.sh`. Never start a Ticket the script didn't return, unless a person names it.
2. **Claim:** `scripts/claim-ticket.sh <n>` is your first write. If it refuses, pick again.
3. **Branch:** `ticket/<n>-<slug>` from the milestone's integration branch `milestone/<Mx>-<slug>`.
4. **Build:** follow the Ticket body and `CODING_STANDARDS.md`, with `tdd` at the named seam. Touch only what the Ticket lists.
5. **Out-of-scope discovery:** create a new issue labelled `needs-triage` that says `Found while working on #<n>`, then carry on with your Ticket. Never widen it.
6. **Stuck:** comment what blocks you, swap `in-progress` for `ready-for-human`, and unassign yourself. Never leave a Ticket silently claimed.
7. **Retro:** before finishing, run `/retro` on your own session. It looks for improvements to the Agent's **environment**: navigation pointers, missing automated checks, coding-standard rules, AGENTS.md bloat, expensive tool calls, no-op instructions and missing information. Post the findings as a comment on the Ticket, then route each one:
   - **mechanical** (a check a machine could run) → a Ticket proposing the CI rule. This is the ratchet.
   - **judgement call** → a proposed change to `CODING_STANDARDS.md`
   - **navigation, information access or AGENTS.md** → a small two-way-door PR
   - **a missing term or decision** → GLOSSARY or an ADR, through grill-with-docs. This is the loop back to the start.

   Never fold retro changes into the Ticket's own PR.
8. **Finish:** the definition of done (`CODING_STANDARDS.md` §6) is met. Merge into the integration branch, then run `scripts/close-ticket.sh`. The completion comment says:
   - what was built, in one paragraph
   - the commit SHA on the integration branch
   - the acceptance scenario IDs that now pass, and the link to the green CI run (added by the script)
   - docs updated (GLOSSARY, ADR, LIFTED.md)
   - follow-up issues created
9. **Abandoned claims:** a claimed Ticket with no commits or comments for 24 hours may be reclaimed by a person. They comment, unassign, and it goes back to the frontier. (M2 replaces this with chub's 30-minute lease.)

A closed Ticket means "merged into the integration branch", not "on `main`". This is on purpose, so progress shows while a milestone is being built. Its Spec staying open says the milestone isn't released yet.

## The milestone lifecycle

1. The earliest open Spec is the **current milestone**. Its integration branch is created from `main` when its first Ticket is claimed.
2. `/implement-spec <spec>` runs the Ticket frontier. Each implementer follows the Ticket lifecycle above, and the merger closes each Ticket.
3. When every Ticket is closed, run `/code-review` on the integration branch, and fix its findings in one Ticket-less commit. Then run a **milestone retro** over the Ticket retros and the code-review findings, so patterns that repeat across Tickets get one fix.
4. Open the milestone PR to `main`:
   - Title: `feat(<milestone>): <summary>`.
   - Body: `Refs #<spec>` (not `Closes`: the Spec stays open until the staging gate passes), plus one Conventional Commit line per Ticket, so release-please writes one changelog entry per Ticket.
5. Merge with squash. release-please opens its Release PR, and merging that cuts the release (`0.<x>.0`). Then close the Spec with a comment linking the release. The next Spec's blocker is now closed, so it becomes the current milestone.

## The autopilot

Development runs unattended (ADR 0013). The **autopilot** is a set of GitHub Actions workflows that run Claude Code headless (`anthropics/claude-code-action`, pinned version), following exactly the lifecycle above:

1. **Pick and build.** It runs hourly, whenever a Ticket closes or a PR merges, and on demand. Each run takes up to *N* frontier Tickets (default 3) and claims each one as `autopilot`. Each Ticket gets its own job and its own fresh context, which builds it and opens a PR into the integration branch.
2. **Merge on evidence.** Branch protection requires every CI check, and the PR auto-merges when green. A post-merge job closes the Ticket with `close-ticket.sh` and the CI link.
3. **Retry, then step aside.** A failed attempt is retried once, starting from the failure bundle. After 2 failures the Ticket is labelled `ready-for-human`, unassigned, and gets a comment saying why. The autopilot moves on to other frontier Tickets, so one stuck Ticket never stops the line.
4. **Finish the milestone.** When a Spec's Tickets are all closed, it runs `/code-review`, fixes the findings, opens the milestone PR and runs the automated release gate (`verification.md` §7). If the gate passes, it closes the Spec and starts the next milestone.
5. **Bugs first.** Open `bug` issues labelled `ready-for-agent` are picked before Tickets.
6. **Limits.** A daily cap on runs and model spend. When it's reached, the autopilot stops until the next day. The kill switch `AUTOPILOT_ENABLED=false` stops it immediately.
7. **Merge danger.** Every PR is labelled `two-way-door` or `one-way-door`. Both auto-merge once green, but a one-way door first needs the extra automated gates in ADR 0013 (security review, migration rehearsal, gate self-test).
8. **Spec review.** A new Spec is reviewed by a fresh Agent before its first Ticket is claimed (ADR 0013).
9. **Retro after every Ticket, and after every milestone; ratchet; daily architecture pass:** see ADR 0013 and lifecycle step 7. Machine-checkable findings become Tickets proposing new CI rules.
10. **Evolution.** Regressions become `bug` issues and are fixed automatically. Improvements become `opportunity` issues and wait for a person's `approved` label (ADR 0018).

People can still claim and build any Ticket by hand with the same scripts. The autopilot skips claimed Tickets.

## For people

- **What's done:** closed issues per Milestone, or `scripts/dev-status.sh`.
- **What's happening now:** open issues labelled `in-progress`.
- **What's next:** `scripts/next-ticket.sh`.
- **History:** `CHANGELOG.md` and the GitHub Releases.
