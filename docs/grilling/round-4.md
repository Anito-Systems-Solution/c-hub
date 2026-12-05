# Grilling, round 4 (2026-12-05): settled

## Decision tree (remaining branches)

```
A. Runs centrally (settled) ─┬ Q24 who people are
                             ├ Q25 who sees what
                             ├ Q27 central storage
                             └ Q31 how it's deployed and installed
B. Record (settled) ─────────└ Q26 how replies and diffs are captured
D. Blueprint (settled) ──────┬ Q28 where parts come from without an LLM
                             └ Q29 when graph, Blueprint and Health recompute
Consumers (settled) ─────────└ Q30 the v1 MCP tool set
Docs (settled) ──────────────└ Q32 chub's own repo breaks ADR 0005
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q24 | Who people are | A chub user is a GitHub user (sign in with GitHub). An agent's identity is person + agent kind + machine + Session id. No separate user database. | **Yes** |
| Q25 | Who sees what | Visibility follows GitHub repo access: whoever can read the repo can read its Sessions, Prompts (already redacted) and Changes. No private Sessions on team repos; the capture client has a visible pause switch for personal work. | **Yes** |
| Q26 | Replies and diffs | The capture client computes each Change's diff **locally**, before and after the agent's edit tool (git when it's a repo, otherwise a file snapshot), and sends it redacted. The final reply and the Session summary come from the agent's own transcript file, read at Stop or SessionEnd with ai-memory's parsers. | **Yes** |
| Q27 | Central storage | **PostgreSQL**: row-level locks for Claims, LISTEN/NOTIFY to push live-overlap warnings, pgvector for doc-similarity checks. Single-laptop mode runs the same thing through Docker Compose. One database engine, not two. | **Yes** |
| Q28 | Blueprint parts without an LLM | chub generates the first draft of a repo's parts deterministically (folders plus Graphify communities), as a PR adding `docs/agents/blueprint.json`. After that, people (or agents through PRs) own it. An LLM refinement is optional, later. | **Yes** |
| Q29 | When analysis runs | Server-side, on every push (GitHub webhook → fetch → Graphify worker → Blueprint → Health). Results appear as a **GitHub check on PRs**, with Health issues and their ready-to-paste fixes. Live clash detection uses file paths from capture only; it doesn't wait for analysis. | **Yes** |
| Q30 | v1 MCP tools | Eight tools: `briefing` (session start: what's in progress here), `next_ticket`, `claim`, `create_work_item` (with duplicate check), `provenance` (file → Changes → Sessions → Prompts → Work Item), `trace` (symbol or route through the graph, each edge explained), `health`, `doc_check` (duplicate, stale or stray?). | **Yes** |
| Q31 | Deployment and install | The server ships as one Docker image (plus Postgres). The capture client is one `chub` CLI (npm) whose `chub install` adds hooks for Claude Code, Codex and OpenCode and writes the `docs/agents/issue-tracker.md` from Q20. | **Yes** |
| Q32 | chub's own repo breaks ADR 0005 | chub's repo keeps `docs/grilling/`, `docs/design/` and `docs/archive/`, none of them allowed places. Once grilling is done, turn the result into a **Spec issue** (`/to-spec`), move research to `docs/research/`, and delete `docs/grilling/`, `docs/design/` and `docs/archive/` (git keeps them). | **Yes** |

## New scope added with this round

- **Skills and agents managed centrally, and used automatically.**
- **A self-improving loop.** References: [Hermes Agent self-improving guide](https://hermes-agent.ai/blog/self-improving-ai-guide) and [google-research/dream-rsi](https://github.com/google-research/dream-rsi). Researched before the questions are asked: see round 5.

## Round 4b (2026-12-05): settled

| # | Question | Answer |
|---|---|---|
| Q33 | Names: Agent, Skill, Agent Definition | **Yes** |
| Q34 | One skills repo is the source of truth; chub distributes from it | **Yes**, but the repo is chosen by each team using chub, not tied to one org (see Q36) |
| Q35 | Self-improvement proposes, humans approve | **Yes**, plus: **every Skill has eval scores as its baseline, and a change is kept only when an eval run proves it scores higher** |
| Q36 | GitHub repo for chub | **Reframed.** chub is a product other teams will use, so it must not assume the owner's org. It needs a Project model like ai-memory's (workspace → projects; see ai-memory's Projects screen). |

**Also added:** the learning loop isn't only about Skills. Logged tool calls and Prompts should also improve how Agents call tools and how they anticipate the user. Two examples from the owner:
- **E2E tests:** instead of an Agent writing a throwaway e2e script every time on a Laravel project, the loop promotes one canonical script, and Agents run it when asked.
- **Test logs:** Agents read code but not the test logs after a run. That's an improvement opportunity.
