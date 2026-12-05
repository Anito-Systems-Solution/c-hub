# The folder structure is gated in CI

Agents working from fresh contexts put files wherever seems reasonable, and over time that turns a repo into `utils/` sprawl and duplicate homes for the same code. So chub's layout is a checked contract.

`layout.config.json` lists every allowed path pattern, each with a purpose. A CI check fails on any file that matches no pattern or breaks the naming rules. dependency-cruiser enforces the import direction within each module: feature folders named after glossary terms, each split into `domain/`, `infra/` and `transport/`. A `pnpm new` scaffolder creates correctly placed skeletons.

The same idea is what chub sells (ADR 0005: one allowed place per kind of doc), so chub's own repo follows it first.

## Considered Options

- **Layer-first (`controllers/`, `services/`, `repositories/` at the top):** rejected, because one Ticket's change would be scattered across the tree and wouldn't match vertical-slice Tickets.
- **Conventions in prose only:** rejected for the same reason as ADR 0009. Agents drift unless a machine says no.
- **ls-lint alone:** it checks names, not which paths may exist. A small allowlist check covers both, and dependency-cruiser covers imports.
