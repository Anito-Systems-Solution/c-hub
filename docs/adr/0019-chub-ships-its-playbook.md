# chub ships the Playbook it was built with

The way chub is built is part of the product. That covers:
- the workflow (grill → spec + tickets → implement → code review → retro, which loops back)
- the coding standards
- the gated folder structure
- "done means proven on the real system"
- structured logging
- the work-list protocol
- merge danger
- Spec review by a fresh Agent
- the autopilot
- retro and ratchet
- the evolution loop

chub bundles all of it as the **Playbook**. When a team installs chub on a Project, the Playbook is applied there. It writes:
- `AGENTS.md`, `CODING_STANDARDS.md`, `GLOSSARY.md` and `docs/adr/`
- `docs/agents/` (verification and work-list rules, and the folder layout explained)
- `layout.config.json` and the CI gates
- the default Skill pack
- the autopilot workflows

From then on, chub enforces it through its PR checks, Claims and MCP tools.

**chub is built with chub.** Every practice chub's own repo relies on becomes a Playbook feature. When that feature ships, chub's repo switches to it and deletes its stop-gap scripts or workflows. chub's own docs are therefore the reference copy of the Playbook, and they must stay generic enough for any team.

Teams can change everything: the Playbook's files are theirs once written, and Workspace settings override its defaults (for example, whether Learning Review approval comes from a person or an automated reviewer). chub ships sensible defaults and doesn't lock them.

## Considered Options

- **Ship the tools, and leave the method to each team:** rejected. Without the method, the tools are bolted onto the same habits that make Agents unreliable.
- **One fixed method with no overrides:** rejected. Teams differ, and chub has to work for teams it has never met.
