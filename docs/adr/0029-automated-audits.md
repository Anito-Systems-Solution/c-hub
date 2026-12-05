# Whole-plan audits run automatically

A single Spec review (ADR 0013) checks one Spec at a time. It can't see a contradiction between two milestones, a missing blocker across Specs or a requirement nothing covers. The six-auditor audit of 2026-12-05 found exactly those problems, so the audit itself becomes automatic (owner requirement 19, in `docs/requirements.md`).

**When it runs:** after every milestone is released, and whenever a new Spec is created.

**What it does:**
1. **Deterministic checks first**, as a script that needs no model:
   - blocked-by cycles, and missing edges where a Ticket uses something another Ticket builds
   - Ticket budgets (ADR 0028) and the Spec's Ticket list against its sub-issues
   - the folder layout gate
   - citation paths: every file and ADR a doc or Ticket cites exists
   - `scripts/verify-upstream-facts.mjs`, which is also wired into CI
2. **Then sliced model reviews.** It fans out N fresh sessions, one per slice (docs and ADRs, and groups of milestones), each within the 150k cap. Each checks its slice for coverage of the requirements and for contradictions with the glossary, the ADRs and other Specs.
3. **Findings are structured.** Every slice writes `audit-findings@1` records: severity, location, evidence and a proposed fix. Each finding is filed as one of:
   - a `bug` for something broken now
   - a `ready-for-agent` Ticket for a fix the plan already covers
   - an Opportunity (ADR 0018) for anything that needs a product decision

**In the product**, this is the `audit` part of the Playbook (ADR 0019), run by `chub audit`. **On chub's own repo**, until that ships, a stop-gap audit workflow does the same and is deleted when chub's repo switches to `chub audit`.

## Considered Options

- **Audit by hand when someone remembers:** rejected. Owners aren't always available (ADR 0013), and the plan drifts between audits.
- **One large audit session:** rejected. A whole-plan read doesn't fit in 150k, and slices find more.

## Consequences

- The audit's deterministic checks also run in CI where they're cheap, so most problems are caught before an audit runs.
- The audit records its own cost against the daily cap, and checks the kill switch first, like every Agent workflow.
