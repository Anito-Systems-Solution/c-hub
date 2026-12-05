# Docs live in each repo; chub indexes them centrally

Each repo has exactly one allowed place per kind of doc: `README.md`, `GLOSSARY.md`, `docs/adr/`, `docs/research/`, `docs/agents/`, and a generated `CHANGELOG.md`. That keeps docs reviewed in PRs alongside the code they describe. Specs live as GitHub issues. Agent scratch notes go to chub, never into a repo. "Central" means chub's index across every repo: it checks for duplicates before an agent creates a doc, flags docs whose source files changed on each push, and warns about stray `.md` files. release-please writes the CHANGELOG from Conventional Commit PR titles; agents never edit it.

## Considered Options

- **One central docs folder outside the repos** (what was first asked for). Rejected: it splits docs from the code and PRs they describe, and it fights the domain-modeling skill's in-repo `GLOSSARY.md` and ADRs.
- **Rely on ai-memory's wiki.** Rejected: verified that it never governs repo docs, its duplicate merging is off by default, and it has no changelog.

## Amended 2026-12-05 (#153)

`docs/requirements.md` is one more allowed place: the owner's numbered requirements register, each entry pointing to the ADR, Spec or Ticket that delivers it. Automated audits check coverage against it (ADR 0029).
