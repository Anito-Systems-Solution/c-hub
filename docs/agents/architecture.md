# chub architecture map

The text map: how the system fits together, the contracts between its parts, and the tech defaults. Vocabulary is from `GLOSSARY.md`, and decisions are in `docs/adr/`. Upstream line references are in `docs/research/lifting-map.md`.

The one source for what is being built is `docs/agents/map.json` (schema: `map.schema.json`). Each component there has its code paths, upstream source, Tickets, dependencies, ADRs and requirements. When the M4 Blueprint exists, `docs/agents/blueprint.json` takes the map over.

## The whole system

```
 Developer machine                                      chub server (Docker, one image)                 GitHub
 ─────────────────                                      ───────────────────────────────                 ──────
 Claude Code ─┐ hooks / plugin                          ┌──────────── apps/server ─────────────┐
 Codex ───────┼──► chub CLI (packages/cli) ── HTTPS ───►│ ingest   api   mcp   webhooks  jobs  │◄── webhooks ── Issues, PRs, pushes
 OpenCode ────┘    · capture + spool                    │   │       │     │       │       │    │──► check runs, PRs, issue writes
                   · redact (packages/redact)           │   ▼       ▼     ▼       ▼       ▼    │     (throttled GitHub App queue)
                   · local diffs                        │        PostgreSQL (+pgvector)        │
                   · chub run (Secrets)                 │   rows · LISTEN/NOTIFY · pg-boss jobs│
                   · chub sync (Skills)                 └───────┬───────────────────┬──────────┘
                   · MCP client config                          │ job: analyse push │ job: run evals
                                                                ▼                   ▼
                                               workers/graph (Python)      GitHub Actions in the
                                               Graphify-lifted extraction  target repo (Eval Suites)
                                               repo@sha → graph JSON
 Browser ──────────────────────────────────────► apps/web (React): Sessions, Work list, Blueprint, Health,
                                                 Docs, Vault, Skills, Learning Review
```

## Components

These are the components in `docs/agents/map.json`, with the same ids and names. The map also holds each one's code paths, upstream source, Tickets, dependencies, ADRs and requirements; its milestone and status come from its Tickets on GitHub.

All TypeScript code is in one pnpm workspace: `apps/server`, `apps/web`, and `packages/{core,redact,cli,analysis,graph-query,playbook}`. The Python worker in `workers/graph` is the only other language (ADR 0004). Per-agent hook scripts live in `hooks/<agent>/` (`capture`).

| Id | Name | Layer | Owns |
|---|---|---|---|
| `repo-machinery` | Repo machinery and CI | external | Monorepo scaffold, quality and layout gates, PR titles and release-please, the LIFTED.md check, the acceptance harness, the GitHub sandbox, Actions limits and licence files |
| `stopgap-autopilot` | Stop-gap Autopilot | external | chub's own unattended builder until M11: Ticket builds, scheduling, milestone PRs, the staging gate, merge danger, Spec review, retros, the architecture pass, audits and the main sync |
| `deploy` | Image, packages and deploy | external | Docker image and npm publishing, the Dokploy staging deploy, the Control instance, and the upgrade policy and self-hosting guide with their drills |
| `core` | Core types and foundation | server | Shared domain types, errors and structured logging that every TypeScript module imports |
| `event-protocol` | Event protocol and ingest | server | Versioned, idempotent event schemas and POST /v1/events, the only way activity reaches the server |
| `server-foundation` | Server foundation | server | Fastify HTTP server, config, the health endpoint, the composition root and the job queue |
| `postgres` | PostgreSQL store | store | The one database: SQL migrations, pgvector and pg_trgm, LISTEN/NOTIFY and the pg-boss tables |
| `identity` | Sign-in and CLI tokens | server | Sign in with GitHub, device login, and CLI tokens that expire, can be revoked and name their machine |
| `workspaces` | Workspaces and Projects | server | GitHub App installations as Workspaces, repos as Projects, repo access, the Workspaces page and settings resolved from git, and what happens to their data on uninstall or Workspace deletion |
| `web-shell` | Web shell | web | The React app frame, routing, sign-in and sign-out that every screen sits in |
| `cli` | chub CLI | client | npm c-hub with binary chub: login, status, config and the command frame other client components plug into |
| `capture` | Session capture | client | Agent hook scripts (hooks/<agent>/), chub hook, the offline spool and upload, capture policy, local diffs, install for Claude Code, Codex and OpenCode, and the pause switch |
| `redaction` | Redaction and masking | client | Pattern redaction and masking of exact Secret values, on the machine and at server ingest |
| `sessions` | Sessions | server | Session records with Prompts, replies, summaries and Changes, and the Session pages |
| `mcp` | MCP server and Provenance | server | The MCP endpoint and its tool registry, and Provenance from a file back to its Sessions and Prompts |
| `github-sync` | GitHub mirror and write queue | server | Issues mirrored as Work Items through webhooks and reconciliation, and the one throttled GitHub App write queue |
| `claims` | Claims and overlap warnings | server | Binding Sessions to Work Items, atomic Claims with a lease, next_ticket, live overlap warnings and the Work list page |
| `briefing` | Briefing and Work Item creation | server | briefing at session start, create_work_item with templates and a duplicate check, and the chub-flavoured tracker doc |
| `graph-extract` | Graph worker | worker | chub-graph extract: deterministic TS/JS and Python graph JSON v1 from repo@sha, plus code metrics |
| `code-analysis` | Analysis on push | server | The job that analyses each pushed commit with the graph worker, stores the code graph and applies retention |
| `graph-query` | Graph queries and trace | server | Search, BFS/DFS, paths, cycles and edge explanations over the code graph, behind the trace tool |
| `blueprint` | Blueprint | server | Routes and HTTP-call matching, Screens, Parts drafting into blueprint.json, the graph@1 builder, the draft PR and likely-unused code |
| `blueprint-viewer` | Blueprint viewer | web | The Blueprint page with edge explanations, Health and Screens panels and broken connections |
| `health` | Health checks | server | Health checks on every analysed commit, dismissals, the PR check run with Playbook rules, the health MCP tool and the Health page |
| `docs-index` | Doc index | server | Indexing Docs from each repo, stray and stale Docs, doc_check with duplicate warnings, and changelog provenance |
| `vault` | Vault | server | Encrypted Secret storage, key rotation, scopes and access rules, resolve, the Vault pages, the secrets MCP tool, and chub secret set/import |
| `secret-runner` | chub run and machine hardening | client | chub run injecting Secrets and masking output, Secret use on the Session, the PostToolUse masking hook and machine hardening |
| `skills` | Skills and Agent Definitions | server | Skill sources, resolved Skills and Agent Definitions, chub sync to every Agent, pin bump PRs, use counts and the Skills page |
| `learning-loop` | Learning loop | server | Detectors and Evidence, Personal Notes, case mining, Proposals with limits and a guard scan, the Learning Review and Project Script promotion |
| `eval-runner` | Eval Suite runner and Proof Gate | client | The Eval Case format, the local and Actions runner, Baselines, the Proof Gate and Project Scripts that need Secrets |
| `signals` | Signals | server | The Signal protocol and tokens, and code, scenario, runtime log, Agent struggle and feedback Signals |
| `evolution-loop` | Evolution loop | server | Evolution Detectors, regression bugs, Opportunity issues and triage, digests, the evolve workflow, Scorecards and the Opportunities page |
| `playbook` | Playbook | server | The Playbook module: docs templates, layout, CI gates, Work Item templates, apply and upgrade PRs, and the evolution, release and audit parts |
| `autopilot` | Autopilot | server | The product Autopilot for Projects: proven criteria, Spec review, planner and caps, build and merge workflows, milestones, staging, retros, the architecture pass and the automated approver |
| `dogfood` | Dogfood and v1 | external | chub's repo adopting the product Playbook and Autopilot, its Workspace Skills Repo, licence notices, the security policy, and v1.0.0 |

## Contracts that tie modules together

These are the high seams. Tests go at these seams, not inside modules.

1. **Event protocol** (`packages/core`): `POST /v1/events`, a batch of versioned, idempotent events (event id = ULID made on the machine). This is the only way activity reaches the server.
2. **Agent hook input → `chub hook <agent> <event>`**: the agent's hook JSON goes in on stdin, and events come out to the spool. Tested with recorded payload fixtures for each agent.
3. **Graph JSON v1** (`workers/graph` → server): nodes, edges (`relation`, `confidence` EXTRACTED|INFERRED|AMBIGUOUS, `confidence_score`, `source_file`, `source_location`, `context`), and communities. One JSON Schema, `packages/core/schemas/graph-json-v1.schema.json`, checks it on both sides. Run it with `chub-graph extract <repo> --out <file>`. `<repo>` must be the root of a git working tree with a commit. The worker logs JSON lines to stderr, and every failure logs one `error` line with a `CHUB_E_*` code. Its exit code names the failure on its own: `0` done, `1` internal error (`CHUB_E_INTERNAL`), `2` not a git working tree with a commit, bare repos included (`CHUB_E_GRAPH_REPO_NOT_FOUND`), `64` bad arguments (`CHUB_E_GRAPH_USAGE`).
4. **graph@1 / Blueprint JSON** (`packages/analysis` → `apps/web`): Floorplan's viewer format, keyed by parts from `docs/agents/blueprint.json`.
5. **MCP tools** (`apps/server`): `briefing`, `next_ticket`, `claim`, `create_work_item`, `provenance`, `trace`, `health`, `doc_check`, `secrets`. Each one is tested through a real MCP client.
6. **GitHub boundary**: every GitHub write goes through one queue, so it is throttled and retried; every GitHub read state comes from webhooks plus reconciliation. Tests replay exchanges recorded from a real sandbox repo, and run live against it at milestone gates (`verification.md`).
7. **Eval Suite case format**: prompt, start state, checks and the held-out flag. The same runner is used locally (`chub eval`) and in Actions.

## Tech choices (defaults for every Ticket)

- **TypeScript:**
  - Node 22 LTS, pnpm workspaces, TypeScript strict, ESM
  - Fastify for the server, Kysely with SQL migrations
  - pg-boss for jobs (Postgres, so no Redis)
  - `@modelcontextprotocol/sdk` (streamable HTTP), Octokit with the GitHub App
  - React + Vite for the web
  - Vitest, plus Playwright for a few web smoke tests
- **Python:** 3.12, uv, pytest, tree-sitter 0.25, networkx.
- **Postgres:** 16, with `pgvector` and `pg_trgm`. Tests run against a real Postgres (Compose service in CI); there are no database mocks.
- **Lifted code:** every lifted file carries a header (upstream repo, path, commit, licence) and a row in `LIFTED.md`. CI checks that the two agree (ADR 0001).

## How work flows while chub is being built

No chub server serves chub's own repo yet, so it uses **plain GitHub Issues** with Matt Pocock's GitHub tracker doc and the Project Scripts. Staging never serves it: every release redeploys staging and may roll it back. Every rule here comes from the decided workflow:
- Each milestone is one **Spec** issue with its **Tickets** as sub-issues, joined by native blocked-by.
- Each milestone also has a GitHub Milestone, whose progress bar shows done/total.
- `/implement-spec` builds one milestone on one integration branch, and that branch merges to `main` as one PR. M0's attended Tickets are the exception: they merge straight to `main`, so the autopilot's workflows can fire (ADR 0013). Every Ticket ends with a retro, and so does every milestone (`working-on-tickets.md`).
- PR titles use Conventional Commits, and release-please writes `CHANGELOG.md` and the version. Each milestone ends in the next v0.0.x release, starting at v0.0.1; v1.0.0 is cut at the end of M11 (ADR 0027).
- A Ticket that adds or changes a domain term updates `GLOSSARY.md` in the same change. A Ticket that makes a hard-to-reverse choice adds an ADR.
- In M11 "Dogfood and v1", once the control instance (ADR 0026) serves chub's repo, the repo switches to the chub-flavoured tracker doc and the product Autopilot, and deletes its stop-gaps (ADR 0019). From then on, chub is used to build chub.
