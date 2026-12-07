# chub

chub is one shared place where a team's people and AI agents can see what agents did, how the code connects, and what's unhealthy in it.

## Playbook

**Playbook**:
The bundled way of working that chub applies to a **Project**: workflow Skills, coding standards, folder layout, verification rules, the work-list protocol, merge danger, autopilot and the learning and evolution loops. It's written into the Project's repo, enforced by chub, and every part can be overridden.
_Avoid_: framework, methodology, boilerplate ("template" is fine for the files a Playbook part writes)

**Autopilot**:
chub's unattended builder for a **Project**. It claims frontier **Tickets**, builds each one in a fresh Agent context, and merges on green checks. It retries once and then hands the Ticket to a person, notifying the owner without stopping the line; infrastructure failures (usage limits, 429/529 errors, outages) don't count as attempts. It stops on the kill switch `CHUB_AUTOPILOT_ENABLED` or when its budget is spent.
_Avoid_: bot, CI agent, worker

## Tenancy

**Workspace**:
One team using chub, linked to the GitHub org or personal account where chub is installed. Both are first-class; chub never requires an org (ADR 0023).
_Avoid_: tenant, team account ("org" and "personal account" mean the GitHub owner type, which code must handle both ways)

**Control instance**:
The stable chub server on Dokploy that serves chub's own repo, separate from staging and with its own GitHub App. It's upgraded only after staging passes, and can fall back to the previous release (ADR 0026).
_Avoid_: prod, dogfood server

**Project**:
One codebase, meaning one GitHub repo, within a **Workspace**. Sessions, Work Items, the Blueprint and Health results all belong to a Project.
_Avoid_: repo (in product language), app, workspace

**Person**:
A human who signs into chub with their GitHub account. People see only the Workspaces and Projects whose repos they can read.
_Avoid_: user (in product language), member

**Device login**:
How `chub login` signs a machine in (RFC 8628): the CLI shows an **Approval code**, the **Person** approves it in the browser, and the CLI gets a **CLI token**. No GitHub token reaches the machine.
_Avoid_: device flow (in product language), pairing

**Approval code**:
The 8-letter code (`XXXX-XXXX`) a **Device login** shows, which the **Person** confirms on chub's `/device` page. RFC 8628 and the API call it `user_code`.
_Avoid_: user code, PIN

**CLI token**:
chub's own bearer token (`chub_cli_…`) that a machine holds after a **Device login**, naming one **Person** and that machine. chub stores only its hash.
_Avoid_: API key, access token (in product language), GitHub token

## Agent activity

**Session**:
One run of one AI agent, from start to end, for one person on one machine.
_Avoid_: conversation, chat ("memory" means the learning loop's rejection memory, and a "run" is a CI or eval run)

**Prompt**:
An instruction a person gives an agent within a **Session**.
_Avoid_: message, query, request

**Change**:
One file modification an agent makes during a **Session**, together with its diff.
_Avoid_: edit, patch (in domain code; "write" is fine for the GitHub write queue)

**Work Item**:
One unit of work the team tracks centrally, as a GitHub issue. Every **Session** belongs to exactly one Work Item. Unplanned work gets one automatically, waiting for triage.
_Avoid_: task, todo, job

**Spec**:
A **Work Item** that describes a whole feature: the problem, the solution, user stories and decisions. It is the parent of its **Tickets**.
_Avoid_: PRD, epic, design doc

**Ticket**:
A **Work Item** that is one thin end-to-end slice of a **Spec**. It fits in one agent context and may be blocked by other Tickets.
_Avoid_: subtask, story

**Claim**:
The hold that says one **Session** is working on a **Work Item**. chub holds it; GitHub only displays it. It is released when the Session ends. A quiet Claim lapses after 30 minutes, so another Session can take it over, and it is released after 2.5 hours. An open tool call keeps it alive for up to 4 hours, and `/clear` hands it to the next Session on the same machine (M2-03).
_Avoid_: assignment, lock, reservation

**Provenance**:
The chain from a file back to the **Changes**, **Sessions** and **Prompts** that produced it.
_Avoid_: history, blame, lineage

**Milestone**:
One numbered stage of a **Project**'s plan (chub's own run M0 … M11), shown as a GitHub Milestone plus one **Spec**. It's done when its release passes the staging gate.
_Avoid_: phase, sprint

**Integration branch**:
The branch `milestone/<Mx>-<slug>` that a **Milestone**'s **Tickets** merge into. It merges to `main` as one milestone PR, and takes in fixes from `main` through an automatic sync PR (ADR 0030). M0's attended Tickets skip it and merge straight to `main` (ADR 0013).
_Avoid_: feature branch, develop

**One-way door**:
A PR that's hard to undo: database migrations and expand/contract steps, Secrets, auth or access rules, CI, gates or the **Autopilot** itself. It auto-merges only after extra automated gates (ADR 0013).
_Avoid_: risky PR, breaking change

**Two-way door**:
A PR that's easy to undo. It auto-merges once its checks are green.
_Avoid_: safe PR, minor change

**Retro**:
The fifth workflow step: an Agent reviews its own **Session** for improvements to its environment, after every **Ticket** and every **Milestone**, and routes each finding (ADR 0013).
_Avoid_: post-mortem, lessons learned

**Ratchet**:
The rule that every **Retro** or review finding a machine could check becomes a **Ticket** adding a CI rule, so the gates only ever get stricter. Parked in chub's own repo until the app is built: findings go to the parking issue #268 instead (ADR 0031).
_Avoid_: tightening, hardening

**Failure bundle**:
The CI artifact a failing test leaves: the scenario ID and failed step, the log lines for its correlation id, the database rows it touched, and Playwright traces, scanned for secrets before upload (`verification.md` §5).
_Avoid_: crash dump, test report

**Scenario**:
One acceptance criterion written from the outside, with an ID such as `M1-04/AC2` and exactly one automated test (`verification.md` §1).
_Avoid_: test case, user story

## Agents and Skills

**Agent**:
A running AI coding tool, such as Claude Code, Codex or OpenCode, used by one person.
_Avoid_: bot, assistant, AI

**Skill**:
A reusable instruction package an **Agent** loads when it is relevant, in the shared SKILL.md format.
_Avoid_: plugin, prompt template, command

**Agent Definition**:
A named, configured helper an **Agent** can start, with its own role, tools and model.
_Avoid_: subagent config, persona

## Codebase

**Blueprint**:
The visual map of a codebase: its parts, files, routes and how they connect. It is the only visual chub has.
_Avoid_: graph view, galaxy, floorplan (`docs/agents/architecture.md` is the "architecture map" of chub's own modules, not the Blueprint)

**Map component**:
One part of chub's own plan in the system map, `docs/agents/map.json`: its code paths, upstream source, **Tickets**, dependencies, ADRs and requirements. Its milestone, **Spec** and status come from its **Tickets** on GitHub. `pnpm map` lists them; the M4 **Blueprint** takes the map over (ADR 0032).
_Avoid_: module (for a map entry), feature, area

**Health check**:
One rule that detects a known, common mistake and offers a ready-to-paste fix. It is a check, not an audit.
_Avoid_: scan, lint (an "audit" is the whole-plan check in ADR 0029; a "finding" is one item in a report such as `retro-findings@1`)

## Learning loop

**Improvement Target**:
Something the learning loop may change: a **Skill**, a **Project Script**, agent instructions, or an automated check.
_Avoid_: artifact, asset ("artifact" is fine for a CI or Actions artifact)

**Project Script**:
One canonical, reusable script in a **Project**'s repo that **Agents** run instead of writing throwaway scripts, such as an e2e test runner.
_Avoid_: helper script, tmp script ("tool" means an Agent's tool call or an MCP tool, never a Project Script)

**Eval Suite**:
The set of cases that measures an **Improvement Target**: trigger cases (is it picked when it should be?) and outcome cases (did the work succeed?).
_Avoid_: benchmark, test set

**Detector**:
A deterministic function that reads **Signals** or recorded **Sessions** and reports **Evidence** of one known problem, with a fingerprint. An LLM never decides that a problem exists.
_Avoid_: classifier, analyser

**Evidence**:
One record a **Detector** produced, pointing at the **Sessions**, tool calls, Prompts or **Signals** behind it. Evidence with the same fingerprint is grouped into one **Opportunity**.
_Avoid_: sample

**Proof Gate**:
The check a **Proposal** must pass to be kept: it beats the **Baseline** on held-out cases by a margin, regresses no case and passes the guard scan. Ties keep the current version (ADR 0007).
_Avoid_: eval check, quality gate

**Workspace Skills Repo**:
The GitHub repo that holds a **Workspace**'s shared **Skills** and runs their **Eval Suites** in its own Actions (`chub-eval.yml`).
_Avoid_: skills folder, skill registry

**Baseline**:
The **Eval Suite** score of an **Improvement Target**'s current version. A change must beat it.
_Avoid_: reference score

**Proposal**:
A change to an **Improvement Target** that the learning loop drafted from evidence, with the **Sessions** that motivated it and its before and after scores.
_Avoid_: suggestion, auto-improvement, patch

**Opportunity**:
A detected weakness or improvement idea, with its evidence and score. It comes from the evolution loop (product code), where it waits for a person to choose it, or from the learning loop (Skills, Project Scripts). A regression is never an Opportunity: it's a bug. A finding a machine could check (a new CI rule) is never an Opportunity either: it becomes a `ready-for-agent` **Ticket** automatically (ADR 0013, ADR 0018).
_Avoid_: idea, suggestion, recommendation

**Signal**:
One measured fact a detector reads, such as an error-code rate, a slow operation, a flaky scenario or a hotspot.
_Avoid_: metric, alert ("event" means an event-protocol message, never a Signal)

**Scorecard**:
A release's results on the product evals: scenario pass rate, performance against budgets, error rate against the error budget, and Health count. The previous release's Scorecard is its Baseline.
_Avoid_: report, dashboard

**Learning Review**:
Where **Proposals** that passed the **Proof Gate** are approved or rejected, by a person or, if the **Workspace** chooses, by the automated approver (ADR 0007). Approving opens a PR, and merging the PR adopts the change.
_Avoid_: approval queue, pending changes

## Secrets

**Secret**:
One private value, such as a password, token or key, stored encrypted in the **Vault**. **Agents** can use a Secret but never see its value.
_Avoid_: credential, env var, key, when you mean a Secret ("key" is fine for an API or encryption key, such as the model key or the master key)

**Secret Reference**:
The name that **Agents** and config use in place of a **Secret**'s value, written `chub://<project>/<env>/<NAME>`.
_Avoid_: secret path, placeholder

**Vault**:
chub's encrypted store of **Secrets**, scoped to a **Workspace**, to a **Project** and environment, or to one person.
_Avoid_: keychain, secret manager, password store
