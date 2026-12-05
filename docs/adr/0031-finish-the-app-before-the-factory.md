# Finish the app before the factory: findings go to one parking issue, planned Tickets build first

In one day the issue list grew by about 30 issues, nearly all about the build machinery: every retro finding and every "a check could have caught this" proposal became its own issue, and the **Autopilot** built bugs before planned **Tickets**. No app work (M1 to M11) had started. So **until the app is built, improvements to the machinery wait on one list, and the Autopilot builds the plan first**:

- **Findings go to the parking issue, not new issues.** A **Retro** finding (lifecycle step 7 in `working-on-tickets.md`) or a bug-fixer's proposed check (question 3 of its root cause analysis) is added as one checklist line to the parking issue #268, "Parked: build-system improvements (later list)", as a comment `- [ ] <finding> (…of #<n>)`, so parallel Agents never overwrite each other. The Autopilot's post-merge retro is read-only and only posts its findings on the Ticket; the milestone retro carries the ones worth keeping to #268. A person promotes items from it at the end of a **Milestone**, or when one starts blocking real work. This amends the **Ratchet** in ADR 0013 and ADR 0018: machine-checkable findings no longer become `ready-for-agent` Tickets on their own.
- **Only real breakages become `bug` issues:** red CI on `main` or an **Integration branch**, a crash, or wrong behaviour a user or a test can see. Style, docs wording and "a check could have caught it" are not bugs; they go to the parking issue.
- **The Autopilot selects frontier Tickets first; bugs fill only the slots left.** One exception: the sweep's `Integration branch <branch> is red` bug still goes first, because it blocks its milestone.
- **M0 holds only what M1 needs.** M0's automation Tickets (#30, #31, #108 to #112, #154, #168) moved to M10 "Playbook and Autopilot".

This is about chub's own build. The product's own ratchet (M10-11 #147) is unchanged.

## Considered Options

- **Keep filing one issue per finding and triage harder:** rejected. Triage was the cost: the list buried the 131 app Tickets, and the Autopilot spent its runs on the machinery.
- **Drop retro findings altogether:** rejected. They are often right; they are just not urgent. One list keeps them without letting them set the order of work.

## Consequences

- The gates stop getting stricter on their own until a person promotes parked items. A finding that keeps causing real breakages shows up as a `bug`, which is still built.
- `next-ticket.sh` and the Autopilot run the plan in order. A bug on a green branch can wait while planned Tickets are free.
