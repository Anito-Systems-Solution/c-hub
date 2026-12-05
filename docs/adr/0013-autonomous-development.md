# Development runs autonomously; people are never a required step

The owner isn't always available, so no part of the development loop waits for a person. That covers picking, building, merging, closing, releasing and deploying. An **autopilot** of GitHub Actions workflows runs headless Claude Code, one fresh context per Ticket. It follows `docs/agents/working-on-tickets.md` exactly:
- PRs auto-merge only when every required check is green.
- Tickets close with CI evidence.
- Milestones release through the automated gate in `verification.md` §7: the full suite, live GitHub and live Agent runs, deployment to Dokploy staging, and smoke scenarios against the deployment.

When the autopilot fails twice on a Ticket, it labels it `ready-for-human` and moves on, so stuck work never stops the line. Everything that needs a person happens **once**, in a bootstrap done before M0 starts:
- adding the model key, the Dokploy token and the GitHub App credentials as repo secrets
- creating the sandbox repo

## Considered Options

- **A person approves each milestone:** rejected, because the owner isn't always available.
- **One long `/implement-spec` session per milestone:** rejected for unattended runs. GitHub job time limits and a single point of failure make it fragile, whereas one job per Ticket keeps every context fresh and every failure isolated. `/implement-spec` stays the way a person drives a milestone by hand.

## Consequences

- Branch protection and required checks are what keep quality up, so the CI gates (ADRs 0009–0011) must be in place before the autopilot is turned on.
- Model spend is capped per day, and the autopilot stops when the cap is reached.
- The first Tickets of M0 (scaffold, gates, logging, server skeleton, acceptance harness, autopilot) are built in an attended session. After that, the autopilot builds the rest.

## Amendments (2026-12-05, after reviewing Matt Pocock's interview)

- **Merge danger is graded, but every PR auto-merges once its automated checks pass.** Each PR is labelled `two-way-door` (easy to undo) or `one-way-door` (database migrations and expand/contract steps, Secrets, auth or access rules, CI, gates or the autopilot itself). A one-way door needs **extra automated gates** before it can merge, and no person:
  - a security review by a fresh Agent, which must pass
  - for migrations, a rehearsal on a copy of staging data, including the rollback
  - for changes to CI, gates or the autopilot, the full gate suite run against its own deliberately failing fixtures
- **Specs are reviewed by a fresh Agent, not a person.** Every new Spec (a new milestone, or an approved Opportunity turned into a Spec) is checked by a fresh Claude Opus 5.5 context before the autopilot builds it. The reviewer checks it against the glossary, the ADRs, the architecture map and the Ticket budget rule. Its findings are fixed before the first Ticket is claimed.
- **Brakes:** a kill switch (repo variable `AUTOPILOT_ENABLED=false`) stops every autopilot workflow at its next step, separately from the spend cap.
- **Retro and ratchet:** Retro is the fifth step of the workflow, as in Matt Pocock's main flow (grill → spec + tickets → implement → code review → retro, which loops back). Every Ticket's job ends with `/retro` on its own session, looking for improvements to the Agent's environment. After each milestone, a milestone retro also combines the Ticket retros with the code-review findings and posts a report on the Spec. Every finding a machine could check becomes a Ticket proposing a new CI rule, so the gates get stricter over time.
- **Daily architecture pass:** `improve-codebase-architecture` runs daily and opens at most one two-way-door PR, or an Opportunity, for its top suggestion.
- **Effort:** builds run at medium effort; failure retries, debugging and acceptance verification run at high effort.
- **Check speed:** PR checks target under 15 minutes, with the acceptance suite sharded across parallel jobs.
