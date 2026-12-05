# Folder structure

Every file in chub has exactly **one** correct place, so any Agent knows where to put new code and where to find existing code without searching. The layout is **gated** (ADR 0010):
- `layout.config.json` at the repo root is the machine-readable source of truth. Every allowed path pattern has a one-line purpose.
- CI runs `pnpm check:layout`, which fails on any file that matches no pattern, or any name that breaks the naming rules.
- `pnpm layout` prints the allowed tree with each purpose.
- `pnpm new <kind> …` creates correctly placed skeletons, so nobody has to guess.

This document explains the reasoning. When it and `layout.config.json` disagree, the config wins and this file gets fixed.

## The repo

```
c-hub/
├── AGENTS.md · CLAUDE.md          rules for every Agent (CLAUDE.md only imports AGENTS.md)
├── README.md · GLOSSARY.md · CODING_STANDARDS.md · LIFTED.md · LICENSE · NOTICE   (Apache-2.0, ADR 0025)
├── CHANGELOG.md                   written by release-please only
├── layout.config.json             this gate
├── package.json · pnpm-workspace.yaml · tsconfig.base.json · eslint.config.js
├── .dependency-cruiser.cjs · knip.json · .jscpd.json · ruff.toml
├── .github/workflows/             CI and release workflows only
├── .agents/skills/                pinned engineering Skills (Matt Pocock pack) for every Agent; never edited, each with its upstream `LICENSE`
├── .claude/skills → .agents/skills   symlink, so Claude Code reads the same single copy
├── apps/                          deployable programs
│   ├── server/                    the chub server (HTTP API, MCP, webhooks, jobs)
│   └── web/                       the web UI
├── packages/                      libraries and the CLI, published or shared
│   ├── core/                      domain types and the event protocol
│   ├── redact/                    redaction and value masking
│   ├── cli/                       npm `c-hub`, binary `chub`
│   ├── analysis/                  routes, Blueprint, Health
│   └── graph-query/               graph queries for `trace`
├── workers/
│   └── graph/                     Python graph extraction
├── hooks/<agent>/                 per-agent hook scripts (lifted from ai-memory)
├── tests/acceptance/<milestone>/  acceptance scenarios on the real Docker image, `M0` … `M11` (see verification.md)
├── tests/fixtures/recorded/       redacted recordings of real GitHub and Agent exchanges
├── tests/fixtures/{door,spec-review,retro,architecture}/   fixtures for the stop-gap gates and their self-tests
├── scripts/                       Project Scripts: repo-level dev scripts (e2e, db reset), plus their `*.json` schemas and rule files
├── docs/
│   ├── adr/NNNN-kebab-title.md
│   ├── research/kebab-title.md
│   ├── requirements.md            the owner's numbered requirements register
│   └── agents/                    docs written for Agents (this file, architecture, rules, issue tracker, blueprint.json)
└── reference/                     upstream clones, gitignored, never edited
```

**No other top-level folders.** There's no `utils/`, `lib/`, `misc/`, `common/` or `helpers/` anywhere in the repo. A file that seems to belong there belongs to a feature, or to that module's `shared/`.

## Inside a TypeScript module: feature first, then layers

Folders are named after **glossary terms**: one folder per feature, mirroring the vertical-slice Tickets. Inside a feature, layers keep concerns apart.

```
packages/<module>/            (or apps/<app>/)
├── package.json              "exports" exposes only src/index.ts
├── src/
│   ├── index.ts              the module's public API, the only import other modules may use
│   ├── <feature>/            kebab-case glossary term: claims/, work-items/, sessions/, secrets/
│   │   ├── index.ts          the feature's facade; other features import only this
│   │   ├── domain/           rules, types and the interfaces (ports) this feature owns; no I/O
│   │   ├── infra/            adapters for the ports: Postgres, GitHub, filesystem, LLM
│   │   └── transport/        how the outside reaches it: routes, MCP tools, CLI commands, hooks, webhooks, jobs
│   ├── shared/               only code used by 3+ features (rule of three)
│   └── lifted/<upstream>/    lifted code in its upstream layout (ADR 0001), reached through one facade
└── test/
    ├── <feature>/            seam tests for that feature, named after behaviour
    └── fixtures/             recorded payloads and sample repos
```

**Layer direction**, enforced by dependency-cruiser:
- `transport → domain ← infra`
- `domain` imports only its own feature's `domain`, other features' `index.ts`, `shared/`, and `@chub/core`
- Nothing imports another feature's internals, and nothing imports `lifted/` except that module's facade.
- `apps/server/src/main.ts` is the **composition root**: the one place where infra adapters are created and handed to features (DIP).
- **The server's own infra lives in `apps/server/src/shared/`** beside the composition root, even when fewer than three features use it: the HTTP server, the database, the migrator and the `/healthz` route. It belongs to the process, not to a feature, so it gets no feature folder and no glossary term. (The glossary's **Health** is code health, not process liveness.)

A layer folder is only created when it has a file. A small feature can be just `domain/` and `transport/` (YAGNI).

## File naming

- **Files and folders are kebab-case.** One main export per file, named after it: `claim-lease.ts` exports `ClaimLease`.
- **Transport and infra files carry a role suffix**, so the kind of file shows in its name:

| Suffix | Kind | Layer |
|---|---|---|
| `.route.ts` | HTTP route | transport |
| `.tool.ts` | MCP tool | transport |
| `.command.ts` | CLI command | transport |
| `.hook.ts` | agent hook handler | transport |
| `.webhook.ts` | GitHub webhook handler | transport |
| `.job.ts` | background job | transport |
| `.page.tsx` / `.view.tsx` | web page / component | transport (web) |
| `.port.ts` | interface a feature owns | domain |
| `.pg.ts` · `.github.ts` · `.fs.ts` · `.llm.ts` | adapter | infra |
| `.test.ts` | test | `test/` only |

- **Database migrations:** `apps/server/migrations/NNNN_verb_object.sql`, forward-only, one change each.

## The web app

`apps/web/src/<feature>/` uses the same features as the server. Pages are `*.page.tsx`, components `*.view.tsx`, and API calls go in one `api.ts` per feature. The lifted Blueprint viewer lives in `apps/web/src/blueprint/lifted/floorplan/`.

## The Python worker

```
workers/graph/
├── pyproject.toml
├── src/chub_graph/
│   ├── cli.py                `chub-graph extract`, the only entry point
│   ├── <feature>/            snake_case: extract/, resolve/, assemble/
│   └── lifted/graphify/      Graphify files in their upstream layout
└── tests/<feature>/ · tests/fixtures/
```

## Changing the layout

Adding a top-level folder, a module, a layer or a suffix means editing `layout.config.json` in its own PR, with the reason in the PR body. A new module or top-level folder also needs an ADR. A Ticket never changes the layout as a side effect.
