# chub

chub is one shared place where a team's people and AI agents can see what agents did, how the code connects, and what's unhealthy in it.

## Playbook

**Playbook**:
The bundled way of working that chub applies to a **Project**: workflow Skills, coding standards, folder layout, verification rules, the work-list protocol, merge danger, autopilot and the learning and evolution loops. It's written into the Project's repo, enforced by chub, and every part can be overridden.
_Avoid_: template, framework, methodology, boilerplate

**Autopilot**:
chub's unattended builder for a **Project**. It claims frontier **Tickets**, builds each one in a fresh Agent context, and merges on green checks. It retries once and then hands the Ticket to a person. It stops on a kill switch or when its budget is spent.
_Avoid_: bot, CI agent, worker

## Tenancy

**Workspace**:
One team using chub, linked to the GitHub org or account where chub is installed.
_Avoid_: org, tenant, account

**Project**:
One codebase, meaning one GitHub repo, within a **Workspace**. Sessions, Work Items, the Blueprint and Health results all belong to a Project.
_Avoid_: repo (in product language), app, workspace

## Agent activity

**Session**:
One run of one AI agent, from start to end, for one person on one machine.
_Avoid_: memory, conversation, run, chat

**Prompt**:
An instruction a person gives an agent within a **Session**.
_Avoid_: message, query, request

**Change**:
One file modification an agent makes during a **Session**, together with its diff.
_Avoid_: edit, write, patch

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
The lock that says one **Session** is working on a **Work Item**. chub holds it; GitHub only displays it. It is released when the Session ends or goes quiet.
_Avoid_: assignment, lock, reservation

**Provenance**:
The chain from a file back to the **Changes**, **Sessions** and **Prompts** that produced it.
_Avoid_: history, blame, lineage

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
_Avoid_: graph view, galaxy, architecture map, floorplan

**Health check**:
One rule that detects a known, common mistake and offers a ready-to-paste fix. It is a check, not an audit.
_Avoid_: audit, scan, finding, lint

## Learning loop

**Improvement Target**:
Something the learning loop may change: a **Skill**, a **Project Script**, agent instructions, or an automated check.
_Avoid_: artifact, asset

**Project Script**:
One canonical, reusable script in a **Project**'s repo that **Agents** run instead of writing throwaway scripts, such as an e2e test runner.
_Avoid_: helper script, tmp script, tool

**Eval Suite**:
The set of cases that measures an **Improvement Target**: trigger cases (is it picked when it should be?) and outcome cases (did the work succeed?).
_Avoid_: benchmark, test set

**Baseline**:
The **Eval Suite** score of an **Improvement Target**'s current version. A change must beat it.
_Avoid_: reference score

**Proposal**:
A change to an **Improvement Target** that the learning loop drafted from evidence, with the **Sessions** that motivated it and its before and after scores.
_Avoid_: suggestion, auto-improvement, patch

**Opportunity**:
A detected weakness or improvement idea, with its evidence and score, waiting for a person to choose it. It comes from the evolution loop (product code) or the learning loop (Skills, Project Scripts). A regression is never an Opportunity: it's a bug.
_Avoid_: idea, suggestion, recommendation, finding

**Signal**:
One measured fact a detector reads, such as an error-code rate, a slow operation, a flaky scenario or a hotspot.
_Avoid_: metric, event, alert

**Scorecard**:
A release's results on the product evals: scenario pass rate, performance against budgets, error rate against the error budget, and Health count. The previous release's Scorecard is its Baseline.
_Avoid_: report, dashboard

**Learning Review**:
Where people approve or reject **Proposals**. Approving opens a PR, and merging the PR adopts the change.
_Avoid_: approval queue, pending writes

## Secrets

**Secret**:
One private value, such as a password, token or key, stored encrypted in the **Vault**. **Agents** can use a Secret but never see its value.
_Avoid_: credential, env var, key

**Secret Reference**:
The name that **Agents** and config use in place of a **Secret**'s value, written `chub://<project>/<env>/<NAME>`.
_Avoid_: secret path, placeholder

**Vault**:
chub's encrypted store of **Secrets**, scoped to a **Workspace**, to a **Project** and environment, or to one person.
_Avoid_: keychain, secret manager, password store
