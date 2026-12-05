# chub

One shared place where a team and their AI agents can see **what agents did**, **how the code connects**, and **what's unhealthy** in it.

chub is a new product. It lifts specific implementation code from three open-source projects instead of forking them:

| Capability | Lifted from | What we want from it |
|---|---|---|
| Activity record ("team brain") | [ai-memory](https://github.com/akitaonrails/ai-memory) (Rust, MIT) | Capture every agent session (prompts, tool calls, changes) into one central store, so any agent or person can see what was done and why |
| Code knowledge graph | [Graphify](https://github.com/Graphify-Labs/graphify) (Python, Apache-2.0 + MIT) | A queryable graph where every edge is explained and tagged EXTRACTED / INFERRED / AMBIGUOUS. Its "dot galaxy" visual is not used. |
| Blueprint + health | [Floorplan](https://github.com/haydenschmitty/floorplan) (Node, MIT) | A visual map of how every file and route connects, dead-code spotting, and Health checks with ready-to-paste fixes |

## Status

**Design phase. No product code yet.** We're working through the design by grilling (a structured Q&A in rounds). See [`docs/grilling/`](docs/grilling/).

The earlier "fork ai-memory" design ([`docs/design/system-design-v2.html`](docs/design/system-design-v2.html)) is **superseded** by the decision not to fork. Its research and upstream facts are still valid.

## Layout

```
chub/
  README.md               this file
  docs/
    grilling/             design Q&A rounds: open questions and answers
    design/               design documents (v2: forking design, superseded)
    research/             facts about the three upstream codebases
    archive/              earlier artifacts kept for reference
      architecture-map-v1/  first map by other agents (self-referential tests; see v2 audit)
  tests/
    facts/                checks every upstream fact the design relies on
  reference/              pinned clones of the three upstreams (gitignored, read-only)
```

Two more files appear as decisions settle: `GLOSSARY.md` (domain terms) and `docs/adr/` (architecture decision records).

## Commands

```sh
node tests/facts/design-facts.test.mjs   # 47 checks against reference/ at the pinned commits
```
