# Lifting map: which upstream code implements each chub capability

Verified 2026-12-05 against the pinned commits in `reference/`.

> **The Ticket bodies on GitHub carry re-verified line ranges, and where they differ from this file, the Ticket wins.** Known corrections:
> - Floorplan's code lives under `skills/floorplan/` (e.g. `skills/floorplan/scripts/build.mjs`).
> - `capture_policy.rs` is about 10k lines, mostly tests; ai-memory also ships a TS copy at `render_shared.rs:553-902`.
> - The hook scripts call ai-memory's `/hook` endpoint, so they need edits.
> - Graphify's walker is copied whole, not trimmed. The lifted total is about 24k lines, not 8–12k.
> - `resolution.py:4261-4975` is Python `uses` plus C/C++ merging, not JS.
> - Floorplan's unused-file check is `health.mjs:2102-2169`. Paths are relative to each repo. "Separability" says how the code would come over: **copy** (as-is), **edit** (light edits), **port** (rewrite following the original), or **rewrite**.

## A. Activity record (ai-memory, Rust)

| Piece | Where | Separability |
|---|---|---|
| Hook scripts per agent (15 dirs, ~27 lines each) and the shared sender | `hooks/<agent>/*.sh` and `*.ps1`, `hooks/_lib.sh:1174-1198` | copy; they work with a server in any language |
| Agent list (~33) | `crates/ai-memory-core/src/ids.rs:240` (`AgentKind`) | copy |
| Agent event names → 11 event kinds | `crates/ai-memory-hooks/src/payload.rs:654-720` (`HookEvent::parse`) | copy |
| Title and body excerpts | `payload.rs:1737`, `:1847`, `:975-1010` | edit |
| Capture policy (no IO) | `crates/ai-memory-hooks/src/capture_policy.rs` | copy |
| Secret redaction plus its test vectors | `crates/ai-memory-core/src/sanitize.rs` (patterns `:491-781`, tests `:1311`) | edit; **the most valuable piece** |
| Native transcript parsers (13 agents: Claude `:1852`, Codex `:2024`, OpenCode `:4278`/`:7213`, Gemini, Copilot, …) | `crates/ai-memory-workstream/src/transcript.rs` | the parse functions are a light edit; finding the transcript files is heavy |
| `/hook` router, session-end summary (`synth.rs`, no LLM), offline spool, the 118 migrations | `hooks/src/router.rs`, `synth.rs`, `cli/.../hook_spool.rs`, `store/migrations/` | port or rewrite (they're tied to ai-memory's own store) |

What the hooks deliver, and what they don't:
- **Payload fields:** the agent's own hook JSON, including `session_id`, `cwd`, `tool_name`, `tool_input`, `tool_response`, `prompt`, `model`, `last_assistant_message` and `transcript_path`.
- **Assistant responses: not kept.** `last_assistant_message` is stripped (`assistant_capture.rs:56`), unless a double opt-in keeps a 2KB excerpt. Only the **transcript parsers** see the full text.
- **File diffs: never.** The Copilot diff field is deliberately skipped (`transcript.rs:3297`).
- **Shell commands:** the command text isn't stored for closed-tool agents. stdout and stderr are capped at 2KB.
- **File → session:** `observations.file_path` plus `Reader::observations_for_file` (`store/src/reader.rs:5097`). It's off by default, only tests call it, and there's no API for it.
- **Which person:** `sessions.actor_user` comes from the auth token or OIDC. Neither git email nor the OS user is used.
- The automatic handoff's `files_touched` is always empty (`router.rs:8123`).

## B. Code knowledge graph (Graphify, Python)

**Scope:** only TS/JS and Python, about 8–12k lifted lines.

**Dependencies:** `tree-sitter` 0.25, `tree-sitter-{python,javascript,typescript}` and `networkx`.

**What gets in the way:** `extract.py:19-238` eagerly imports about 40 other-language extractors, so `extract()` has to be rewritten. The shared walker `_extract_generic` (`extractors/engine.py:9278-15093`, about 190 `ts_module` branches) has to be trimmed down to those two languages.

| Piece | Where | Separability |
|---|---|---|
| Python and JS/TS extractors | `extract.py:2466`, `:2558`; configs `:1566-1660`, `extractors/models.py` | edit |
| Import edges, Python import repointing, docstring nodes | `extract.py:888-1279`, `:286-887`, `:1990-2973` | edit or copy |
| Member-call resolution, cross-file call resolution and confidence promotion | `extract.py:6673-7476`, `~14880-14990` | port |
| JS module resolution (tsconfig aliases, workspaces, package exports), import/export facts, cross-file `uses` edges | `extractors/resolution.py:59-1188`, `:1419-4155`, `:4261-4975` | mostly copy |
| ids, base, python_scope, typescript_tags, rcfile, security (~1.6k lines) | as named | copy |
| Graph assembly and evidence merging | `build.py:1800`, `:268-321`, `:749` | edit, or rewrite as ~100 lines of networkx |
| Query functions (pure networkx) | `serve.py`: `_score_query` 939, `_bfs` 1566, `_dfs` 1597, `_subgraph_to_text` 1620, `_find_node_tiers` 2403, `_resolve_single_node` 2619, `_weakest_shortest_path` 3058, `_confidence_tag` 3088, `_import_cycles_text` 3106 | copy |

**How confidence tags are assigned:**
- **EXTRACTED** is used for anything read directly from the syntax tree. A cross-file call becomes EXTRACTED (score 1.0) only when the caller imports the target.
- **INFERRED** is 0.85 for a call with no import evidence, an untyped member call, or `indirect_call`, and 0.95 for an import followed by a use.
- **JS/TS calls with no import evidence are dropped.**
- **AMBIGUOUS is never produced without an LLM** (`llm.py:562,605`). A rule-based AMBIGUOUS needs a new rule, for example "a call name that resolves to several candidates". `paths.py:483` is a starting point.

**Edge explanation fields:** `relation`, `confidence`, `confidence_score`, `source_file`, `source_location` (`L<n>`), `weight`, `context` (field, parameter_type, return_type, call, argument, …), `metadata`. These are structured fields, not prose.

## C. Blueprint, dead code, health (Floorplan, Node, zero dependencies)

| Piece | Where | Separability |
|---|---|---|
| Viewer (2.5k lines) and its UI panels (~1.3k) | `assets/viewer.html`, `assets/ui/*.js` | edit or copy |
| ELK layout (elkjs 0.9.3, EPL) | `assets/vendor/elk.bundled.js` | copy |
| Graph queries (no imports) | `assets/graph-query.js` | copy |
| Scanner, extractors, import resolution, routes and request matching, screens | `scripts/scan.mjs`, `lib/extract.mjs`, `lib/resolve.mjs`, `lib/routes.mjs` (`matchCalls` :400), `lib/screens.mjs` | copy or edit |
| Health checks (2.3k + C# 256) | `lib/health.mjs` (`findIssues` :1302, `buildHealth` :1368), `lib/health-csharp.mjs` | copy; ~5 call sites need decoupling from node kinds |
| Graph builder (writes graph@1, :562-601) | `scripts/build.mjs` | port, to remove the dependency on the LLM-written `architecture.json` |

**Health checks:**
- **The checks:** secrets and credential files, committed `.env`, secrets in browser-visible env vars, Supabase RLS, Firebase rules, Stripe webhook signatures, CORS, unprotected endpoints, unused files, large files, localhost URLs, a "what was checked" summary, and dismissals.
- **All 21 ready-to-paste `fix:` texts are template strings in code.** No LLM is involved.

**"Unused file" is file level only** (`health.mjs:2103-2152`). A file counts as unused when it has no incoming link, isn't an entrypoint, route or flow step, isn't a test, script or special file, and its stem appears in no other file. Results are capped at 5 issues, all low severity. **There's no detection of unused functions or exports.**

**Flows are linear stories** (`{steps:[{node, note}]}`), either written by the LLM or saved by a user. There's **no model of error paths, sad paths or edge cases anywhere.**

**Two ways to get the parts the viewer needs:**
- **Hard dependency on `architecture.json`:** `build.mjs` stops without it (:61). Parts, file ownership, kinds, labels, tour and flows all come from it.
- **Works without it:** scan, per-file issues, imports, routes, call↔route matching and screens.
- **Replacement:** a deterministic grouping (folders, packages or graph clusters) keeps the viewer, health checks and screens working.

## Facts that bear on the language decision (round 2)

1. **The ai-memory code worth reusing is small.** Hook scripts and event mapping work with a server in any language. The sanitizer patterns and vectors, capture policy, excerpts and transcript parsers are portable. The rest is cheaper to rewrite.
2. **Graphify's value is ~10k lines of Python resolution logic.** A non-Python product reuses its tree-sitter queries but must port that logic.
3. **Floorplan is regex-based JS with zero dependencies, and its viewer already speaks graph@1.** A JS or TS product copies it nearly as-is.
4. **There are two extraction engines with different accuracy:** Graphify's tree-sitter versus Floorplan's regex. Pick one for the graph, and keep Floorplan's extraction only for what Graphify lacks (routes, HTTP calls, screens, health).
5. **Hooks alone can't give the full record you want (responses, diffs).** That needs the transcript parsers and/or git snapshots at session start and end.
