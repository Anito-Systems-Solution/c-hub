# Development runs autonomously; people are never a required step

The owner isn't always available, so no part of the development loop waits for a person. That covers picking, building, merging, closing, releasing and deploying. An **autopilot** of GitHub Actions workflows runs headless Claude Code, one fresh context per Ticket. It follows `docs/agents/working-on-tickets.md` exactly:
- PRs auto-merge only when every required check is green.
- Tickets close with CI evidence.
- Milestones release through the automated gate in `verification.md` §7: the full suite, live GitHub and live Agent runs, deployment to Dokploy staging, and smoke scenarios against the deployment.

When the autopilot fails twice on a Ticket, it labels it `ready-for-human`, notifies the owner and moves on, so stuck work never stops the line. Everything that needs a person happens **once**, in a bootstrap done before M0 starts. M0-00 (#10) is the checklist, and every item ends in a secret, variable, setting or resource a script can check:
- the model credential (Claude OAuth token or Anthropic key) and the Claude GitHub App
- the autopilot GitHub App, the machine user and its token, and the test GitHub App
- the sandbox repos and the test member (see the 2026-12-05 #153 amendment below)
- Dokploy staging (project, API token, DNS and domain, registry access, master key) and the control instance (ADR 0026)
- npm, the spend and run caps, the kill switch and the repo settings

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
- **Brakes:** a kill switch (repo variable `CHUB_AUTOPILOT_ENABLED=false`) stops every autopilot workflow at its next step, separately from the spend cap.
- **Retro and ratchet:** Retro is the fifth step of the workflow, as in Matt Pocock's main flow (grill → spec + tickets → implement → code review → retro, which loops back). Every Ticket's job ends with `/retro` on its own session, looking for improvements to the Agent's environment. After each milestone, a milestone retro also combines the Ticket retros with the code-review findings and posts a report on the Spec. Every finding a machine could check becomes a `ready-for-agent` Ticket proposing a new CI rule, so the gates get stricter over time (never an Opportunity; see the #153 amendment).
- **Daily architecture pass:** `improve-codebase-architecture` runs daily and opens at most one two-way-door PR, or an Opportunity, for its top suggestion.
- **Effort:** builds run at medium effort; failure retries, debugging and acceptance verification run at high effort.
- **Check speed:** PR checks target under 15 minutes, with the acceptance suite sharded across parallel jobs.

## Amended 2026-12-05 (#153)

The 2026-12-05 audit (#153) found that the plan above couldn't start on its own, and left gaps. These rules apply from now on.

- **The bootstrap list is M0-00's.** Besides the items above, the one-time bootstrap covers:
  - the org `Anito-Systems-Solution` and an **org sandbox** repo, **plus** a personal-account sandbox, so both owner types are tested live (chub never requires an org, ADR 0023)
  - a **read-only test member**, for access-check scenarios
  - the `release` webhook event on the test App
  - the App permissions **Members: read** and **Variables: read**
  - `EMBEDDINGS_API_KEY`, for the duplicate-doc check
  - an **OpenAI key for Codex**, for the live Codex runs
  - the **control instance** on Dokploy, separate from staging, with its own GitHub App installed on c-hub (ADR 0026)
  - the bot token type: a **classic** token with `repo` scope, unless the org makes a fine-grained token work, because a fine-grained token can't target another personal account's repos
  - **credential-expiry alerts**: a scheduled job warns before the bot token, the Claude OAuth token, the GHCR token or `NPM_TOKEN` expires
  - **npm trusted publishing** (OIDC) after the first publish, after which `NPM_TOKEN` is deleted
- **M0's attended Tickets merge straight to `main`.** GitHub runs `schedule`, `issues` and `workflow_run` triggers only from the default branch, so workflows that sit on an integration branch never fire. M0-01, M0-02, M0-03, M0-12, M0-05, M0-13, M0-15a and M0-15b are built in the attended session and merged to `main` one by one. Every later Ticket, from the rest of M0 on, uses the integration-branch flow in `docs/agents/autopilot.md`.
- **One kill switch name.** It's `CHUB_AUTOPILOT_ENABLED`, both in chub's stop-gap workflows and in the product. `AUTOPILOT_ENABLED` is retired.
- **CI-rule findings become Tickets, never Opportunities.** A retro, code-review or architecture finding that a machine could check becomes a `ready-for-agent` Ticket proposing the rule, with no person involved. That keeps the ratchet turning when nobody is around. Judgement calls go to a `CODING_STANDARDS.md` proposal; product improvements go to Opportunities (ADR 0018). The product keeps the same split (M10-11 #147).
- **Infrastructure failures aren't attempts.** A job that stops because of a usage limit, a 429 or 529 response, or a GitHub, Anthropic or Dokploy outage is retried later and doesn't count towards the two failed attempts.
- **Hand-offs notify the owner but never stop the line.** A Ticket labelled `ready-for-human` notifies the owner. The autopilot carries on with other frontier Tickets. If the milestone is otherwise finished, the stuck Ticket can be deferred to the next milestone, so the milestone can still ship.
- **`released-with-fixes`.** When the staging gate fails after the milestone PR has merged, the release isn't re-cut. Staging is rolled back (with expand/contract migrations or a database snapshot restore, so the older version can start), the failure becomes a `bug` labelled `ready-for-agent` at the front of the queue, and the Spec gets the label `released-with-fixes` and stays open. It closes when a patch release with the fix passes the gate. Bugs are picked before Tickets, so the autopilot fixes it next with no person involved.
- **Budgets.** Every Agent session, including autopilot jobs and audits, has a hard cap of about 150k tokens. Each Ticket's ~90k figure is its planning estimate (ADR 0028).
- **Automated audits** run after every milestone and every new Spec (ADR 0029).
- **The repo is public** and stays within GitHub's free Actions limits; the autopilot reads only issues and comments by repo members (ADR 0024).

## Amended 2026-12-06 (ADR 0031)

- **The ratchet is parked until the app is built.** Retro findings and proposed checks no longer become `ready-for-agent` Tickets; each is a checklist line on the parking issue #268, and a person promotes items from it. Only real breakages become `bug` issues.
- **Frontier Tickets before bugs.** The autopilot picks frontier Tickets first and bugs fill the slots left, except the sweep's `Integration branch <branch> is red` bug, which still goes first. A released-with-fixes bug is filed against a red release, so it is a real breakage, but it now waits for a free slot.
