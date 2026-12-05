# Upstream inventory (verified 2026-12-05)

Facts from reading the source at the pinned commits (see `reference/README.md`). The ones the design depends on are checked by `tests/facts/design-facts.test.mjs`.

## ai-memory (Rust, ~720k lines incl. tests, 11 crates)

- **Process:** one binary. `ai-memory serve --transport http` is a long-running daemon on `127.0.0.1:49374`, one per data dir (`.serve.lock`). Hooks POST to it.
- **Crates:**
  - `core`: types, ids, sanitizer, repository identity
  - `store`: SQLite, 118 migrations, single writer actor, FTS5 + brute-force vectors with RRF
  - `wiki`: markdown pages in git; the only page write path
  - `hooks`: `/hook` ingest, session-end synthesis, handoffs and briefs
  - `mcp`: 27 tools, plus an 8-tool `core` profile
  - `llm`: 11 providers, local MiniLM embeddings on by default
  - `consolidate`, `workstream` (reads native agent transcripts), `web` (askama + `/api/v1`), `cli` (composition root, private)
- **Capture:** hook scripts in `hooks/<agent>/` send the agent's own hook JSON to `POST /hook?event=&agent=&cwd=&session_id=`. Stored event kinds: session-start, user-prompt, pre/post-tool-use, pre-compact, stop, session-end, and others. A local spool with idempotency keys handles offline.
- **Observations:** a file path per observation exists (V99), but `[ingest] index_file_paths` is **off by default**.
- **Data:** `wiki/<ws_uuid>/<proj_uuid>/*.md` is the source of truth for pages only. Sessions, observations, handoffs, feedback and users live **only** in the DB.
- **Project identity:** marker `.ai-memory.toml` → git remote (upstream, else origin) → folder name. Parity fixture: `crates/ai-memory-core/fixtures/remote_identity_cases.json`.
- **Integration:**
  - Its own docs say to integrate over HTTP/MCP.
  - Writes go through `memory_write_pages_batch` and `/admin/write-page`, both tested.
  - It has users, API keys and project grants for team mode.

## Graphify (Python ≥3.11.5 <3.15, ~119k lines, 9,416 tests)

- **Pipeline:** detect → extract (tree-sitter, 36 cross-file resolvers) → build → cluster → analyze → report → export.
- **Library API:**
  - Entry points: `extract(paths, *, root=)`, `build_from_json`, `cluster`, `to_json`.
  - Always pass `root=`. Set `PYTHONHASHSEED=0` yourself; only the CLI does it.
- **graph.json:**
  - Format: NetworkX node-link, `directed:false`, but **link order is direction**. Load with `paths.load_node_link_graph`.
  - Node fields: `id`, `label`, `file_type`, `source_file`, `source_location`.
  - Edge fields: `source`, `target`, `relation`, `confidence`, `confidence_score`, `source_file`, `source_location`, `context`, `also_seen[]`.
  - Confidence: EXTRACTED 1.0; INFERRED 0.95–0.55; AMBIGUOUS 0.1–0.3.
- **IDs:** `ids.normalize_id` (casefold + NFKC, `[^\w]+`→`_`). Symbols are `{path-stem}_{name}`.
- **Clustering:** Louvain by default; Leiden needs the `[leiden]` extra (graspologic-native on Python 3.13+).
- **Querying:**
  - MCP has 13 tools (`query_graph`, `shortest_path`, `affected`, `get_neighbors`, …).
  - Ranking is lexical (IDF + trigram), with no LLM and no embeddings.
  - A path's confidence is its weakest hop. Ambiguous lookups exit with code 3.
- **LLM:** optional, and only for docs, PDFs, images, community labels and dedup. Code is never sent to an LLM. `GRAPHIFY_BACKEND=none` turns it off.
- **Gotchas:**
  - `GRAPHIFY_OUT` is read once, at import.
  - Without `GRAPHIFY_BACKEND` set, it looks for API keys in the environment on its own.
  - It installs git hooks, agent hooks and an OpenCode plugin.
- **Size:** about 52% of the code is language-specific extraction and resolution. The AST cache schema (62) is bumped whenever extraction behaviour changes.

## Floorplan (Node 18+, ~16k lines, zero npm deps, 486 tests)

- **Scripts:** status, scan, plan, build, describe, refresh, recent, open. They're top-level CLI scripts (they read argv and exit), so they **can't be imported as a library**. Use `--json --out` and `FLOORPLAN_UNATTENDED=1`.
- **Scanner:**
  - Regex-based, approximate by design.
  - Endpoints for Express, Fastify, Koa, Hono, NestJS, Next.js, Firebase, Flask, FastAPI, Django, Go (net/http, Gin, Echo, chi, Fiber), Rust (Actix, Axum), Spring, ASP.NET, Laravel, plain PHP, Serverless and Supabase Edge.
  - A request↔endpoint matcher with right-to-left segment scoring.
- **Data:**
  - `architecture.json` is LLM- or human-authored: parts with glob rules (`paths`, `exclude`, `packages`, `hosts`), edges, flows and a tour. **build fails without it.**
  - `graph.json` (`floorplan/graph@1`, undocumented, defined in `build.mjs:562-618`) is derived.
  - `r:` and `s:` IDs depend on position.
- **LLM jobs** (in `workflow.json`): architecture, plain_language, update_architecture, descriptions, recent_work. No driver ships with it.
- **Health checks:** secret, env-file, public-env-secret, database-rules (Supabase RLS, Firebase), stripe-webhook, cors, unprotected-endpoint, unused-file, large-file, hardcoded-url. Each issue includes `fix[]`.
- **Viewer:** `viewer.html` with ELK layout (elkjs, EPL-2.0), cards, drill-down, flows and the Health panel. Its server is on :4378 and the API needs a token. The Ask bar shells out to `claude` or `codex`.
