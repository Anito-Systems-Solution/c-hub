# Working on chub

Workflow: grill-with-docs → to-spec + to-tickets → implement (`tdd`) → code-review → **retro**, which loops back so the next run goes better. One Spec per milestone, Tickets as sub-issues. Stay inside your Ticket; anything else is a line on the parking issue #268, or a `bug` issue if it's a real breakage (ADR 0031). See `docs/agents/working-on-tickets.md`.

Where things are:
- **Your work:** `scripts/next-ticket.sh`, then `scripts/claim-ticket.sh <n>`. Finish with the retro (`docs/agents/working-on-tickets.md` step 7), then `scripts/close-ticket.sh`.
- **Session limit:** about 150k tokens per session. Slice the work across sub-agents, and near the cap hand off through the issue and a new thread. See `docs/agents/sessions.md`.
- **Domain words:** `GLOSSARY.md`. **Decisions:** `docs/adr/`. **Requirements:** `docs/requirements.md`. Don't reopen them inside a Ticket.
- **What's being built and where your Ticket fits:** `pnpm map`, `docs/agents/map.json`.
- **Modules and test seams:** `docs/agents/architecture.md`.
- **Where files go:** `docs/agents/folder-structure.md` (`pnpm layout`, `pnpm new <kind>`).
- **Project Scripts:** the Ticket scripts above, `scripts/layout.mjs` (`pnpm layout`, `pnpm check:layout`) and `scripts/new.mjs` (`pnpm new <kind>`), which share `scripts/layout-rules.mjs`. Also `scripts/check-pr-title.mjs` (`pnpm check:pr-title "<title>"`), the PR title gate. And `scripts/check-lifted.mjs` (`pnpm check:lifted`), the LIFTED.md and NOTICE gate. And `scripts/check-migrations.mjs` (`pnpm check:migrations --base <ref>`), the migrations expand/contract gate. And `scripts/merge-on-green.mjs`, which merges every green PR to `main` and hands the rest to a person. And `scripts/scan-bundle.mjs <dir>`, the pre-upload secret scan and redaction of failure bundles and traces. And `scripts/ci-duration.mjs --run <id>`, the PR checks 15-minute budget check. And `scripts/record-fixtures.sh <suite> [scenario-id]`, which re-records a suite's GitHub cassettes from both sandboxes (in Actions: `record-fixtures.yml`). And `scripts/autopilot.mjs`, the autopilot's decisions (`names`, `checks-verdict`, `pr-for-commit`, `cost`, `enabled`, `trusted`), and `scripts/autopilot-protect.sh`, which sets the `main` and `milestone/**` rulesets. And `scripts/autopilot-sync.mjs`, which builds a sync PR's head against the last synced main commit. And `scripts/map.mjs` (`pnpm map [<id> | --ticket <n>]`, `pnpm check:map`), the system map and its sync gate. And `scripts/deploy-staging.sh` (`<version>`, `plan`, `record-state`, `wait`, `restore-snapshot`), which deploys a release to Dokploy staging through its API. And `scripts/release-artifacts.sh` (`dry-run`, `verify`, `publish-image`, `publish-npm`), which builds, checks and publishes the release image and the `c-hub` tarball.
- **Writing acceptance scenarios:** import the harness from `tests/acceptance/harness/index.ts` (`useChub`, `installCli`, `browser`, `waitFor`, `step`).
- **How "done" is proven, and how to log:** `docs/agents/verification.md`. Never call work done without a green CI run.
- **Coding standards:** `CODING_STANDARDS.md`. The reviewer and CI apply it, and failing checks tell you what you broke.
- **Lifted code:** in `lifted/` folders, recorded in `LIFTED.md`.

Never edit `CHANGELOG.md` or anything under `reference/`.

## Agent skills

### Issue tracker

GitHub Issues in `Anito-Systems-Solution/c-hub`, with one Spec per milestone and Tickets as sub-issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The default five triage labels, plus `spec`, `ticket`, `in-progress` and `bug`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
