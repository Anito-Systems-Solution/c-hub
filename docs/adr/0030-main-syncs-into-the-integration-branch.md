# Fixes on `main` reach the open integration branch through an automatic sync PR

The **Autopilot** runs only from `main` (ADR 0013), so fixes to it, to CI and to the Project Scripts have to land on `main` while a **Milestone** is open. Its **Integration branch** was cut from an older `main`, so Ticket PRs into it would run and ship stale copies. So **whenever `main` has commits the integration branch lacks, the Autopilot's sweep opens one sync PR from `main` into that branch, with auto-merge**. It merges once green like any other PR.

**What may go straight to `main` while a milestone is open:** only the machinery, meaning the Autopilot, CI, the Project Scripts, agent docs and retro fixes. Product code (server, CLI, web, worker) always goes through the integration branch, even small fixes. This keeps sync PRs small and unlikely to conflict, and keeps the milestone PR the one place product changes reach `main`.

**A conflicting sync PR** gets `ready-for-human` and a comment to the owner. Tickets keep building on the integration branch while it waits.

## Considered Options

- **Forbid fixes on `main` while a milestone is open:** rejected. The Autopilot couldn't be repaired mid-milestone, and a broken Autopilot stops the line.
- **Push `main` into the integration branch directly after every push to `main`:** rejected. It needs a ruleset bypass, and a sync would skip the checks every other change passes.

## Consequences

- Sync PRs squash (the rulesets allow only squash), so the integration branch never contains `main`'s own commits. The sweep counts what's new from the last merged sync PR, not from the branch.
- The milestone PR carries the synced changes again. They match `main`, so they add nothing to its diff.
