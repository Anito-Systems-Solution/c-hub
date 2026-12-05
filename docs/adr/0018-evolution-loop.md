# Fixes are automatic; evolution is chosen by a person

chub keeps improving the product code of every Project, chub's own repo included, through the **evolution loop**:
- Deterministic detectors read **Signals**: failing or flaky scenarios, error-code rates in staging and production logs, slow operations against budgets, Health findings, hotspots (files that change often and are complex), code near the lint limits, areas that keep producing bugs, places where Agents struggle (Sessions that fail, get corrected or loop on the same files), and user feedback issues.
- Each release gets a **Scorecard**, and the previous one is its Baseline.

**A regression is a fix, not a choice.** A failing scenario, a new error code, a broken Health check or a worse Scorecard becomes a `bug` labelled `ready-for-agent`, and the autopilot fixes it.

**An improvement is an Opportunity, and a person chooses.** Each Opportunity is one GitHub issue labelled `opportunity` and `needs-triage`, with no milestone and an evidence template. A fingerprint means repeats add evidence to the existing issue instead of opening a new one.
- A weekly digest issue ranks Opportunities by impact × confidence ÷ effort.
- The `approved` label turns one into work: a new Spec and milestone, or one Ticket in the next milestone.
- `wontfix` with a reason suppresses its fingerprint.
- At most 20 are open at once; a new one must outscore the lowest, which is then closed as `stale`.

Approved evolution milestones ship as minor versions, and `fix:` changes ship as patches (before 1.0, both ship as the next v0.0.x patch release; ADR 0027). Approved work never jumps ahead of the milestone being built. An LLM only writes up an Opportunity and never decides that one exists.

## Considered Options

- **Opportunities as Tickets or milestones:** rejected, because those mean committed work and would make the plan unreliable.
- **GitHub Discussions:** rejected. They have no states, assignees or blocking links, and aren't Work Items.
- **Fully automatic evolution:** rejected. What to build next is a product decision, and that is the person's job.

## Amended 2026-12-05 (#153)

- **CI-rule findings are fixes too, never Opportunities.** A retro, code-review, audit or architecture finding that a machine could check (a new lint rule, layout rule or gate) becomes a `ready-for-agent` Ticket proposing that rule, in the current or next milestone, and the autopilot builds it with no person involved (ADR 0013). This is the ratchet. Opportunities are only for improvements a person should choose. The product follows the same rule (M10-11 #147).
- **chub's own repo** runs this loop on the product only after the dogfood cut-over in M11 "Dogfood and v1". Until then, chub's repo uses its stop-gap workflows (ADR 0019).
- Every evolution and Opportunity workflow records its model cost against the daily cap and checks the kill switch `CHUB_AUTOPILOT_ENABLED` first (ADR 0013).

## Amended 2026-12-06 (ADR 0031)

- In chub's own repo, machine-checkable findings go to the parking issue #268 instead of becoming `ready-for-agent` Tickets, until a person promotes them. The product's rule (M10-11 #147) is unchanged.
