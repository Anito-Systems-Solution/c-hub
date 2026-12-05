# Does ai-memory handle central docs and a changelog? (checked 2026-12-05)

Checked against `reference/ai-memory` at `cceb659`. Short answer: **only partly for docs, and not at all for a changelog.**

| Belief | Verdict | Why |
|---|---|---|
| Agent docs are kept in one central place outside the repo | **PARTLY** | Its own memory pages live centrally in a data-dir wiki (`decisions/`, `concepts/`, `gotchas/`, `procedures/`, `sessions/`, …) and a team can share them through one server with per-project grants. But it **doesn't govern repo docs at all**: "ai-memory never touches files in the project repository — a `docs/adr/` directory managed there … is outside ai-memory entirely" (`routing_skills/ai-memory-durable-pages/SKILL.md:124`). Its installed agent instructions even tell agents to keep decisions in the repo's ADR folder when one exists (`routing_snippet.rs:87-98`). |
| No duplicates | **Mostly FALSE** | It versions pages written to the same path, renames session pages whose titles collide, and runs a daily lint for duplicate titles that only reports. Merging similar pages (`dedup_cold_clusters`, the LLM "dream" pass) is **off by default** and covers only old session pages, never decisions or concepts. |
| No stale docs | **PARTLY** | Only session pages decay by default. Code-change staleness exists: pages can list `source_files` (file + commit), and `ai-memory check-diff` / `lint` run in a checkout report pages whose files changed. But agents must fill in `source_files` by hand, the check is manual, and the server's daily lint can't see the repo. |
| A centralized, accurate CHANGELOG | **FALSE** | Nothing generates one. `log-YYYY-MM.md` is a raw hook-event log that nothing reads back. |

## Worth lifting

- **Central doc store:**
  - the wiki folder layout and how folders map to page types (`core/src/okf.rs:1080-1112`)
  - the marker-block mechanism that writes instructions into CLAUDE.md/AGENTS.md (`core/src/routing_snippet.rs`), reworded to steer agents to chub
  - team grants
- **Duplicate detection:**
  - title collision keys (`consolidate/src/consolidator.rs:4679-4828`)
  - the lint rules `duplicate` and `similarity_candidate` (`consolidate/src/lint.rs:502-700`)
  - cosine clustering (`consolidate/src/cold_cluster.rs`), applied to every page type, not just old session pages
- **Staleness, the best piece:** `consolidate/src/source_files.rs` and `cli/src/commands/check_diff.rs`. They list the git files changed since a commit and the pages tied to those files. In chub, `source_files` would be filled in automatically from the Session's Changes, and the check would run on every push.
- **Changelog:** nothing to lift. It has to be built.
- **ADR format:** only a template inside the instructions (`SKILL.md:104-122`): Status proposed/accepted/superseded, then Context / Decision / Consequences. No code enforces it.
