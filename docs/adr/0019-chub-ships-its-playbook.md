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

## Amended 2026-12-05 (#153)

- **Product completeness (requirement 17).** "Every practice chub's own repo relies on" includes the parts the audit found missing. Each is a Playbook part that `chub` installs and upgrades:
  - `evolve`, the `chub signals collect` CI step, the log shipper and the `chub.evolution.json` template (ADR 0018)
  - a Conventional Commit PR-title gate and the release-please config, so every Project gets an accurate generated CHANGELOG (requirement 5)
  - a Skills bootstrap that installs the Skills the build brief calls (`tdd`, `code-review`, `retro`, `to-spec`, `to-tickets`)
  - the **audit** part and `chub audit` (ADR 0029)
  - every Agent workflow records its cost against the daily cap and checks the kill switch `CHUB_AUTOPILOT_ENABLED` first
- **The cut-over is in M11 "Dogfood and v1".** chub's repo switches from its stop-gaps to the product in one run from `main`, after M10 is on staging. The cut-over deletes the stop-gaps, including M0-17a/b's (`door.yml`, `door*.mjs`, `door-rules.json`, the security-review schema and brief, `rehearse-migration*`, `gate-self-test`). Until the control instance exists (ADR 0026), chub's repo stays on the Project Scripts. It is never served by staging, which every release redeploys and may roll back.
- **chub's own Workspace settings.** chub's Workspace uses the automated approver and counts solo or automated Evidence (ADR 0007), and CI-rule findings become Tickets (ADR 0018), so nothing in chub's own loop waits for a person except choosing Opportunities.
- **The Playbook works on personal accounts.** Every part works on a repo owned by a personal account, with the label fallbacks (ADR 0014). chub never requires an org (ADR 0023).
