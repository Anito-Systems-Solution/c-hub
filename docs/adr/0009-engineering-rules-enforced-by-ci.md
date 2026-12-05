# Engineering rules are enforced by CI wherever possible

Many Agents and people will write chub's code in parallel, each starting from a fresh context, so code quality can't depend on anyone remembering the rules. `docs/agents/engineering-rules.md` defines them. Every rule a machine can check is checked in CI:
- ESLint/Ruff limits on function size, nesting, complexity and parameters
- jscpd for duplication
- knip for unused code (YAGNI)
- dependency-cruiser for module and layer boundaries, as architecture fitness functions
- strict TypeScript and mypy

The rest is checked by `/code-review` against the same file.

Lifted code is exempt from the size and style rules. It lives in `lifted/` folders behind a chub-owned facade, so it stays easy to compare with upstream (ADR 0001).

## Considered Options

- **Rules as prose only (AGENTS.md):** rejected, because Agents drift and reviewers miss things.
- **Applying all rules to lifted code too:** rejected, because reformatting would make upstream diffs unreadable and turn every copy into a rewrite.
