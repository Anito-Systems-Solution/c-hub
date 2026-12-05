# Grilling, round 1 (2026-12-05): settled

Method: [grill-with-docs](https://github.com/mattpocock/skills/tree/main/skills/engineering/grill-with-docs). Each question carries a recommendation, so "yes" accepts it.

## Settled before this round

- **Don't fork.** Lift implementation code (bits and pieces) from each upstream, and don't reinvent what they already solve.
- **From ai-memory:** a centralized record of what every agent (yours or a teammate's) did: prompts, changes, everything, like an engineering team's work log, because humans can't keep up with agent speed. Test case: another agent finding `tests/facts/design-facts.test.mjs` should be able to learn what it is and why it exists.
- **From Graphify:** shared, queryable codebase context for agents and humans. Trace dependencies, every edge explained, EXTRACTED tagging. Its "dot galaxy" output is not used.
- **From Floorplan:** a visual blueprint of how all the code connects, dead code made visible through broken connections, and Health checks with ready-to-paste fixes ("a check, not an audit").
- **Project lives at** `/Users/anthony/devtony/chub`.

## Decision tree

```
A. Where it runs ............ Q1   → later: auth, people/agent identity, privacy
B. What a record contains ... Q2, Q3 (provenance), Q4 (agents)
C. Code graph scope ......... Q5
D. Blueprint ................ Q6 (one view), Q7 (dead code), Q8 (sad paths)
   Consumers ................ Q9
   Names .................... Q10
E. Language / how code is lifted → round 2 (depends on A–D + the code map)
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q1 | Where it runs | One self-hosted central server, with thin capture clients on each machine that queue events while offline. Must also run on a single laptop for one person. | **Yes** |
| Q2 | What a record captures | Who (person, agent, model, machine, repo, branch), every prompt, every tool call (edits with diffs, commands with exit codes), the final response, and a session summary. No raw thinking. Secrets redacted on the machine before sending. | **Yes** |
| Q3 | Provenance | File level, recorded when the agent writes the file (no commit needed), linked to commits later. Line level postponed. | **Yes** |
| Q4 | Day-one agents | Claude Code, Codex, OpenCode. Then Cursor, Gemini CLI, Copilot CLI. | **Yes** |
| Q5 | Graph languages and LLM | TS/JS + Python first. Building the graph is deterministic, with no LLM. | **Yes** |
| Q6 | One visual | The Floorplan blueprint is the only view, backed by Graphify data, with an explanation on every connection. No galaxy. | **Yes** |
| Q7 | What "dead code" means | "Likely unused" at symbol and file level, with confidence and the reason. Never auto-delete. | **Yes** |
| Q8 | Sad paths and edge cases | v1 = Floorplan's Health checks as they are. Sad-path rules are an explicit v2 item: the upstream code doesn't detect them. | **Yes** |
| Q9 | Who reads it | One MCP server for agents and one web UI for humans, both on the central server. | **Yes** |
| Q10 | Names | Session, Prompt, Change, Provenance, Blueprint, Health check. "Brain" and "memory" are not domain terms. | **Yes** |

## Facts that arrived after the round was asked (see `../research/lifting-map.md`)

- **Q2:** ai-memory's hooks never capture diffs, and they strip the assistant's response. Capturing everything Q2 recommends needs ai-memory's transcript parsers (13 agents) and/or our own git snapshot at session start and end. That's extra work, not lifted code.
- **Q3:** file → session lookup exists upstream (`observations.file_path`) but is off by default and has no API. chub must make it a first-class feature.
- **Q5:** without an LLM, Graphify never produces AMBIGUOUS. JS/TS calls with no import evidence are dropped rather than tagged. A rule-based AMBIGUOUS ("a name that resolves to several candidates") is new work.
- **Q7:** Floorplan's dead-code check is file level only (capped at 5 issues). Symbol-level "likely unused" has to be built on Graphify's graph.
- **Q8 (confirmed):** Floorplan has no model of sad paths or edge cases at all.

## Recorded

- Terms → `GLOSSARY.md`: Session, Prompt, Change, Provenance, Blueprint, Health check.
- ADRs → `docs/adr/0001-lift-code-dont-fork.md`, `docs/adr/0002-central-team-server.md`.

## Next

Round 2: language and how code is lifted (copy as-is, adapt, or port), using the code map of reusable pieces.
