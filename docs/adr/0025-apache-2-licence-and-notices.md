# chub is Apache-2.0 and ships its third-party notices

chub is licensed under the **Apache License, Version 2.0**. The repo root holds:
- `LICENSE`: the full Apache-2.0 text.
- `NOTICE`: chub's own line, then the notices of the projects chub lifts code or Skills from (ADR 0001, `LIFTED.md`).

The projects and their licences, checked against their `LICENSE` and `NOTICE` files in `reference/`:

| Project | Licence | What `NOTICE` carries |
|---|---|---|
| Graphify | **Apache-2.0** (relicensed from MIT; earlier MIT contributions stay available under MIT) | Graphify's own `NOTICE` verbatim, plus its retained MIT notice from `LICENSE-MIT` |
| ai-memory | MIT | copyright line and MIT permission text |
| Floorplan | MIT | copyright line and MIT permission text |
| Matt Pocock's skills | MIT | copyright line and MIT permission text |

Graphify is Apache-2.0, not "MIT or Apache". Any doc or Ticket that says otherwise is wrong.

**Where the notices ship:**
- The container image copies `LICENSE` and `NOTICE` into the image (for example `/usr/share/doc/chub/`).
- The npm package lists `LICENSE` and `NOTICE` in its `files`, so they are in every published tarball.
- Each vendored Skill folder in chub's repo carries its upstream licence unedited, in a file named `LICENSE`. Vendored Skills are never edited; adaptations go in overrides.
- `chub sync` writes the upstream MIT `LICENSE` next to every pack-sourced Skill it installs in a Project, so the notice travels with the Skill.

A CI check fails when a `lifted/` folder or vendored Skill has no matching `LICENSE`, or when `NOTICE` misses a project listed in `LIFTED.md`.

## Considered Options

- **MIT:** rejected. Apache-2.0 matches Graphify, the largest lifted code base, and gives an explicit patent grant.
- **No licence until v1:** rejected. A public repo with no licence can't legally be reused, and lifted code needs its notices from the first commit.
- **A copyleft licence (AGPL):** rejected. chub is meant to be self-hosted freely by any team, and copyleft would deter that.

## Consequences

- New lifted code or Skills from a project not yet in `NOTICE` must add that project's notice in the same PR.
- `NOTICE` is reviewed whenever `LIFTED.md` changes.
