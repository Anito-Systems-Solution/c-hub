# chub architecture map

The map every Ticket points to. It says which modules exist, what each owns, how they talk, where each one's code is lifted from, and which milestone builds it. Vocabulary is from `GLOSSARY.md`, and decisions are in `docs/adr/`. Upstream line references are in `docs/research/lifting-map.md`.

Until the M4 Blueprint exists, this file is the map. After that, `docs/agents/blueprint.json` holds the parts, and this file keeps only the module boundaries and contracts.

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

## Modules

All TypeScript modules are in one pnpm workspace. The Python worker is the only other language (ADR 0004).

| Module | Owns | Talks to | Lifted from | Milestone |
|---|---|---|---|---|
| `packages/core` | Domain types and the **event protocol** (zod schemas, versioned): Session, Prompt, ToolCall, Change, Work Item, Claim, Secret Reference… | everyone imports it | ai-memory `AgentKind`, `HookEvent::parse` (ported) | M0, M1 |
| `packages/redact` | Pattern redaction plus masking of exact values chub handed out | used by cli and server | ai-memory `sanitize.rs` patterns and test vectors (ported) | M1, M6 |
| `packages/cli` → npm `c-hub`, binary `chub` | `install`, `login`, `status`, `hook` (capture entry), spool and upload, local diffs, `claim`, `create`, `run`, `secret`, `sync`, `eval`, and from M9–M10 `signals`, `autopilot`, `audit` | server API, the agents' config files | ai-memory hook scripts (copied), capture policy and transcript parsers (ported) | M0–M10 |
| `apps/server` | HTTP API, event ingest, GitHub App (auth, webhooks, throttled write queue), MCP server, job queue, Vault crypto, access checks, evolution loop, Playbook | Postgres, GitHub, workers/graph, Actions | ai-memory synth/router ideas (rewritten) | M0–M10 |
| `packages/analysis` | Routes, HTTP-call↔route matching, screens, Blueprint parts drafting, graph@1 builder, Health checks, likely-unused | consumes graph JSON; used by server jobs | Floorplan `scan.mjs`, `lib/*.mjs`, `health.mjs`, `build.mjs` (copied or ported) | M4 |
| `packages/graph-query` | Graph queries for `trace`: search, BFS/DFS, paths, cycles, edge explanations | used by server | Graphify `serve.py` query functions (ported to TS on graphology) | M3 |
| `workers/graph` (Python) | `chub-graph extract <repo> → graph.json` for TS/JS and Python, deterministic | invoked by a server job | Graphify extractors, resolution, ids, build (trimmed to 2 languages) | M3 |
| `apps/web` | Every human screen, including the Blueprint viewer | server API | Floorplan `viewer.html`, `assets/ui/*`, ELK (copied or edited) | M0–M10 |
| `hooks/` | Per-agent hook shell scripts that call `chub hook` | cli | ai-memory `hooks/<agent>/*` (copied) | M1 |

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
- `/implement-spec` builds one milestone on one integration branch, and that branch merges to `main` as one PR. M0's attended Tickets are the exception: they merge straight to `main`, so the autopilot's workflows can fire (ADR 0013). Every Ticket ends with `/retro`, and so does every milestone (`working-on-tickets.md`).
- PR titles use Conventional Commits, and release-please writes `CHANGELOG.md` and the version. Each milestone ends in the next v0.0.x release, starting at v0.0.1; v1.0.0 is cut at the end of M11 (ADR 0027).
- A Ticket that adds or changes a domain term updates `GLOSSARY.md` in the same change. A Ticket that makes a hard-to-reverse choice adds an ADR.
- In M11 "Dogfood and v1", once the control instance (ADR 0026) serves chub's repo, the repo switches to the chub-flavoured tracker doc and the product Autopilot, and deletes its stop-gaps (ADR 0019). From then on, chub is used to build chub.
