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
