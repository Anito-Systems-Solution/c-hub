# GitHub is the work-list; chub holds the claims

Every **Work Item** is a GitHub issue, written in Matt Pocock's Spec and Ticket templates (Tickets are sub-issues with native blocked-by), on one org-level Project board. GitHub has no atomic claim, and it sees every locally run agent as its human, so a **Claim** is a lease held in chub (renewed by Session activity, released after 30 minutes of silence or at session end). chub then mirrors the Claim onto the issue: assignee, status, and a `Claimed by` field. Agents claim and create Work Items through `chub` commands, set up through a chub-flavoured `docs/agents/issue-tracker.md`; every other tracker operation stays plain `gh`.

## Considered Options

- **Claim by `gh issue edit --add-assignee @me`** (the skills' default). Rejected: two agents of the same person, or two simultaneous claims, both "win".
- **A tracker inside chub.** Rejected: people already live in GitHub, and Matt's skills are built for it.

## Amended 2026-12-05 (#153)

chub never requires an org (ADR 0023). On a personal-account repo there is no org-level Project board, issue types or org issue fields, so chub uses a user-level Project board where one exists and the label fallbacks (ADR 0014) otherwise. Both owner types are first-class and tested.
