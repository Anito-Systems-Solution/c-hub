# Coding standards

The one place that defines how code is written in this repo. Matt Pocock's `/code-review` skill reads this file on its Standards axis, alongside its built-in code-smell baseline, and CI enforces every rule a machine can check (ADR 0009). Don't add coding rules anywhere else. Propose a change to this file instead.

Every Ticket, written by a person or an Agent, follows these rules. Maintainable code is clean, readable and easy to change or scale without breaking what already works.

Each rule says how it's **enforced**:
- **[CI]** means a machine fails the build.
- **[review]** means `/code-review` checks it against this file.

A rule nothing enforces is a wish, so whenever a review rule can become a CI rule, it should (ADR 0009).

References: Ousterhout, *A Philosophy of Software Design* (2018); Evans, *Domain-Driven Design* (2003); Ford & Richards, *Fundamentals of Software Architecture* (2020); Kleppmann, *Designing Data-Intensive Applications* (2017).

## 1. Core principles

| Principle | What it means here | Enforced |
|---|---|---|
| **DRY** | One business rule lives in one place. Copying is fine until the **third** use (rule of three); a shared rule (Claim expiry, access check, redaction) is never copied. | [CI] jscpd duplicate check (≥ 50 tokens, outside tests and `lifted/`); [review] |
| **KISS** | The simplest thing that passes the acceptance criteria. No clever algorithms where a loop and a query will do. | [review] |
| **YAGNI** | Build only what the Ticket's acceptance criteria need: no options, settings, flags or extension points "for later". | [CI] knip (unused exports, files, dependencies); [review] |
| **Separation of Concerns** | Each module owns one area (`architecture.md` §Modules). Within a module, keep three layers apart: transport (HTTP/MCP/CLI/hooks), domain (rules), and infrastructure (Postgres, GitHub, filesystem). | [CI] dependency-cruiser layer rules |
| **Law of Demeter** | Talk to direct collaborators only. No `a.b().c().d()` chains into another module's internals, and no importing another package's private files. | [CI] package `exports` maps and dependency-cruiser "no deep imports"; [review] |

## 2. SOLID, applied without ceremony

| Principle | What it means here | Enforced |
|---|---|---|
| **SRP** | A module, file or function has one reason to change. A file that does two jobs gets split. | [CI] max 300 lines per file; [review] |
| **OCP** | Grow by adding: a new Health check, detector, Agent kind or MCP tool is a new entry in a registry, never another `if` in shared code. | [review] |
| **LSP** | Every implementation of an interface passes that interface's shared contract tests (for example every Agent capture adapter runs the same fixture suite). | [CI] contract test suites |
| **ISP** | Interfaces are small and named by role (`ClaimStore`, `SecretCipher`), not one `Repository` with 30 methods. | [review] |
| **DIP** | Domain code depends on interfaces it owns. Postgres, GitHub, the filesystem, the clock and LLM calls are injected. | [CI] dependency-cruiser: `domain/` may not import infrastructure or SDKs |

**Where these principles pull against each other:**
- **OCP and DIP vs YAGNI.** Add an interface only at a real seam: a contract in `architecture.md`, something with two implementations, or something a test must replace (clock, GitHub, LLM). Never speculatively.
- **Small functions vs deep modules (Ousterhout).** Keep functions small, but keep **module interfaces small and deep**: a few powerful entry points that hide a lot. Don't split one idea into many shallow classes ("classitis"), and don't pass data through layers that add nothing.

## 3. Practical coding rules

| Practice | Rule | Enforced |
|---|---|---|
| **Meaningful names** | Names use `GLOSSARY.md` words: `Session`, `Claim`, `WorkItem`, never `run`, `lock`, `task` (DDD ubiquitous language). Booleans read as questions (`isExpired`). No abbreviations except well-known ones (`id`, `url`, `sha`). | [review]; [CI] lint bans the glossary's _Avoid_ words in identifiers inside `domain/` |
| **Small functions** | Aim for ≤ 30 lines at one level of abstraction. | [CI] ESLint `max-lines-per-function` 40, `max-params` 3 (use an options object), `complexity` 10; Ruff `C901` 10, `PLR0913` 4, `PLR0915` 40 |
| **Reduce nesting** | Guard clauses and early returns. | [CI] ESLint `max-depth` 3, `no-else-return`, `no-nested-ternary`; Ruff `PLR1702` |
| **Self-documenting code** | Code says *how*; comments say *why* (a non-obvious choice, a constraint, a link to an ADR or issue). No commented-out code. No `TODO` without an issue number. | [CI] lint rule for `TODO(#n)` only; [review] |
| **Testing and TDD** | Every Ticket is built with the `tdd` skill (red, green, refactor), starting from its acceptance scenarios. Real system first: see `verification.md`. No mocks of chub's own code or Postgres; GitHub and Agents are replayed from real recordings. A bug fix starts with a failing scenario. | [CI] mock ban; every acceptance criterion ID has a test; tests must pass; [review] |
| **Logging and errors** | In the product modules (`apps/`, `packages/`, `workers/`): structured JSON logs at every boundary with a correlation id; typed errors with `CHUB_E_*` codes; nothing swallowed; Secrets never logged. See `verification.md` §4. | [CI] no empty or silent `catch`; log-redaction acceptance check; [review] |
| **Logging in Project Scripts** | Project Scripts in `scripts/` are dev and CI tooling, not product code. They print plain one-line errors and, where CI reads them, JSON lines with `level` and `event`. `CHUB_E_*` codes and correlation ids apply only to the product modules, so don't ask a script for them. Nothing swallowed and Secrets never printed still apply. | [CI] no empty or silent `catch`; [review] |
| **Consistent style** | TS: Prettier plus typescript-eslint strict-type-checked, no `any`, no non-null `!`. Python: Ruff format plus Ruff lint, mypy strict. One config at the repo root. | [CI] |
| **Regular refactoring** | Leave touched code a little cleaner (boy-scout rule), inside the Ticket's scope. A larger clean-up becomes its own Ticket through `/improve-codebase-architecture`, never smuggled into a feature. | [review] |

## 4. Data and architecture rules (from *DDIA* and *Fundamentals of Software Architecture*)

- **Events are immutable and idempotent.** Each has a client-made ULID; ingest dedupes by it, and replaying a spool never double-counts.
- **Schemas evolve, they don't break.** Event and Graph JSON versions are additive. Database migrations are forward-only, and each migration does one thing. A destructive change follows expand → migrate → contract across separate Tickets.
- **Invariants live in transactions.** "One Claim per Work Item" is a database constraint plus a row lock, not an application check.
- **Every external call has a timeout, a retry policy, and goes through one gateway** (the GitHub write queue, the LLM client).
- **Architecture rules are fitness functions.** Module boundaries, layer direction and forbidden dependencies are dependency-cruiser rules run in CI, so the architecture can't drift without the build turning red.

## 5. Lifted code

Lifted code follows ADR 0001, **not** sections 1–3:
- It lives in a `lifted/` folder inside its module, so a diff against upstream stays readable.
- It keeps its upstream structure and formatting. Only the edits the Ticket needs are made, and each is noted in LIFTED.md.
- Size, complexity, duplication and style rules don't apply to `lifted/`. Licence headers and tests do.
- chub code reaches it only through one chub-owned facade in that module (DIP, Law of Demeter), so it can be replaced later without touching callers.

## 6. Definition of done for every Ticket

1. Built with `tdd`. Every acceptance criterion is a scenario with an ID and one acceptance test, run against the real Docker image (`verification.md`). At least one sad-path scenario. New error paths have log lines, and in the product modules `CHUB_E_*` codes (§3).
2. CI is green on the integration-branch commit, and the run is linked in the completion comment: format, lint, typecheck, unit, integration and acceptance tests, mock ban, duplicates, knip, dependency rules, layout, LIFTED.md check, PR title.
3. Domain terms match `GLOSSARY.md`. A new or changed term is added to it in the same PR. A hard-to-reverse choice gets an ADR.
4. `/code-review` has been run, including a security pass for one-way-door changes (ADR 0013), and its findings are fixed or answered.
5. The retro has been run on the Ticket's session, and its findings are posted and parked on #268 (`working-on-tickets.md` step 7).
6. The Ticket stayed in scope. Anything discovered outside it goes where `working-on-tickets.md` step 5 says (a `bug` issue for a real breakage, otherwise a line on #268), not extra code.
7. The PR title is a Conventional Commit. Nobody edits `CHANGELOG.md` by hand.
