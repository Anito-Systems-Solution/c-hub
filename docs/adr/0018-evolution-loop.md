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

Approved evolution milestones ship as minor versions, and `fix:` changes ship as patches. Approved work never jumps ahead of the milestone being built. An LLM only writes up an Opportunity and never decides that one exists.

## Considered Options

- **Opportunities as Tickets or milestones:** rejected, because those mean committed work and would make the plan unreliable.
- **GitHub Discussions:** rejected. They have no states, assignees or blocking links, and aren't Work Items.
- **Fully automatic evolution:** rejected. What to build next is a product decision, and that is the person's job.
