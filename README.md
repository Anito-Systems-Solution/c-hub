# chub

One shared place where a team and their AI Agents can see **what Agents did**, **how the code connects**, and **what's unhealthy** in it.

chub is a self-hosted team server plus a `chub` CLI. It records every Agent Session, routes work through GitHub Issues with atomic Claims, keeps a code graph, Blueprint and Health checks, indexes docs, stores Secrets that Agents use without seeing, manages Skills, and runs a learning loop that improves Skills only when evals prove it.

It lifts specific implementation code from open-source projects instead of forking them (ADR 0001, `LIFTED.md`):

| Capability | Lifted from |
|---|---|
| Activity record | [ai-memory](https://github.com/akitaonrails/ai-memory) (Rust, MIT) |
| Code knowledge graph | [Graphify](https://github.com/Graphify-Labs/graphify) (Python, Apache-2.0 + MIT) |
| Blueprint and Health | [Floorplan](https://github.com/haydenschmitty/floorplan) (Node, MIT) |

The repo also includes engineering Skills by Matt Pocock (MIT), from [mattpocock/skills](https://github.com/mattpocock/skills), vendored unedited in `.agents/skills/`.

## Status

**In development.** Progress, what's next and what's in progress: the repo's Milestones and Issues, or `scripts/dev-status.sh`.

## Start here

- `AGENTS.md`: the rules for every Agent and person working on chub
- `GLOSSARY.md`: domain language
- `CODING_STANDARDS.md`: the coding standards every change follows (enforced by CI and `/code-review`)
- `docs/agents/`: the architecture map, folder structure, verification and work-list rules
- `docs/adr/`: decisions
- `docs/research/`: facts about the upstream code

## Commands

```sh
scripts/dev-status.sh                 # milestone progress, work in progress, next Ticket
scripts/next-ticket.sh                # the next Ticket to work on
node scripts/verify-upstream-facts.mjs   # checks the upstream facts the design relies on (needs reference/)
```
