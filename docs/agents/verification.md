# Verification: how we know it really works

**"Done" is decided by evidence, never by an Agent's say-so.** A Ticket is done only when its acceptance scenarios pass against the **real, running system**: the Docker image built from the branch, a real Postgres, the real `chub` CLI installed from its packed npm tarball, real git repos, and data recorded from real Agents. When something fails, the logs must say what, where and why, precisely enough for an Agent to reproduce it (ADR 0011).

**Local prerequisites.** Besides Node (`.nvmrc`) and pnpm, the gates and acceptance tests need `uv` (it runs Ruff and mypy in `workers/graph`, and fetches Python 3.12 itself) and `actionlint`. Neither comes with `pnpm install`. On macOS, run `brew install uv actionlint`.

**The acceptance run starts Docker only when it needs it.** The first `useChub()` of a run builds `chub:acceptance` from the working tree (unless `CHUB_IMAGE` names an image) and starts the run's network and Postgres. A run of scenarios that never call it, such as the repo gates, starts nothing. That first build counts against the 120-second test timeout. If a cold build takes longer, build the image first with `docker build -t chub:acceptance .` and set `CHUB_IMAGE=chub:acceptance`.

## 1. Acceptance criteria are runnable scenarios

Every acceptance criterion in a Ticket is a **scenario** a person would recognise, with an ID:

```
M1-04/AC2  A Claude Code Session is recorded end to end
  Given  a running chub server and a Project for a real git repo
  And    `chub install` has been run in that repo from the packed c-hub tarball
  When   the recorded hook payloads of a real Claude Code Session are played through the installed hooks
  Then   `chub status` shows the Session as uploaded
  And    the Session page lists its 3 Prompts, 5 tool calls and 2 Changes with diffs
  And    the server log has a `session.recorded` line with the same session id and no error lines
```

Rules:
- **Written from the outside.** It describes what a person does and sees, through the CLI, HTTP, MCP, the browser or GitHub, never internal functions.
- **Every scenario has exactly one automated test**, named by its ID, in `tests/acceptance/<milestone>/`. A criterion without a test isn't a criterion.
- **Every scenario checks the logs as well as the result:** the expected event line is there, and no unexpected `error` lines are.
- **Sad paths count.** Each Ticket has at least one failure scenario (bad input, server down, GitHub refusing, offline) that checks the user-facing message and the logged error.

## 2. Test levels: real first

| Level | What runs for real | Where | Is it proof of done? |
|---|---|---|---|
| **Acceptance** | the production Docker image, Postgres, the CLI from its packed tarball, the browser (Playwright), real git repos | `tests/acceptance/` | **Yes, this is the proof** |
| **Integration** | one module through its seam, with real Postgres, filesystem, git and Python worker | `<module>/test/<feature>/` | supporting |
| **Unit** | pure domain rules only (lease expiry maths, redaction patterns) | `<module>/test/<feature>/` | never on its own |

Only two things can't run for real on every PR, and they are handled without hand-written fakes:

| Outside system | PR CI | Milestone gate and nightly |
|---|---|---|
| **GitHub** | **replay** of HTTP exchanges *recorded from the real sandbox*; a recording that no longer matches fails, it isn't silently patched | **live**, against two sandbox repos (one org-owned, one on a personal account, ADR 0023) and the test GitHub App |
| **AI Agents and LLMs** | **replay** of hook payloads, transcripts and model responses *recorded from real runs* | **live** headless Claude Code, Codex and OpenCode runs, on the Workspace's API key with a cost cap |

Re-recording is a script (`scripts/record-fixtures.sh <suite> [scenario-id]`). Recordings are redacted and committed, so anyone can see exactly what the tests replay.

**The GitHub replay layer** (`tests/acceptance/harness/github/`, M0-14). The harness runs a proxy, and the chub server reaches GitHub only through it (`CHUB_GITHUB_API_URL`, `CHUB_GITHUB_WEB_URL`). `CHUB_GITHUB_MODE` picks one of three modes:

| Mode | Where | What the proxy does |
|---|---|---|
| `replay` (default) | PR CI | serves the scenario's cassette; any request it can't match answers `599`, logs `replay.mismatch` and fails the scenario |
| `record` | `scripts/record-fixtures.sh`, `record-fixtures.yml` | forwards to GitHub, then redacts and writes the cassette |
| `live` | `nightly-live.yml` (03:00 UTC), `pnpm test:acceptance:live` | forwards, without recording or matching |

- **Cassettes:** `tests/fixtures/recorded/github/<suite>/<org|personal>/<scenario-id>.json`. The real owner and repo appear as `sandbox-owner/sandbox-repo`, and the reader as `sandbox-reader`.
- **Both sandboxes:** write GitHub scenarios with `describeEachSandbox(suite, …)` so they run on the org sandbox and on the personal one (ADR 0023). `onlySandbox(kind, reason)` limits a scenario to one kind. `CHUB_SANDBOX=org|personal` narrows a local run.
- **Re-recording:** dispatch `record-fixtures.yml` with the `suite` input (and `--ref <branch>` to record a branch's scenarios). It opens a PR with the new cassettes into that branch. Secrets can't be read back from GitHub, so recording runs in Actions.
- **Drift:** when `nightly-live` fails, it files or updates one `bug` + `ready-for-agent` issue, `Nightly live GitHub run failed`.

**Banned in tests** [CI]: `vi.mock`, module mocking, monkey-patching, and hand-written stand-ins for chub's own code or Postgres. The only allowed substitutes are the replay layer, an injected clock and an injected id generator.

## 3. Determinism

- **Same input, same result, every time.** Clock and ids are injected, random seeds are fixed, and Docker images are pinned by digest.
- **Test fixtures are real code at pinned commits.** For example, the graph worker is tested on `reference/` repos at their pinned SHAs, with golden output files.
- **No sleeps.** Tests wait for a condition with a timeout and report what they were waiting for.
- **Isolation:** a fresh database per test file and a temporary directory per test. Tests can run in any order.
- **A flaky test is a bug.** It's quarantined with an issue the same day, never retried until it happens to pass.

## 4. Logging and errors

This section is for the product modules (`apps/`, `packages/`, `workers/`). Project Scripts in `scripts/` follow their own, lighter rule in `CODING_STANDARDS.md` §3.

**Structured logs in every product module.** JSON lines: pino in TypeScript, the standard `logging` module with a JSON formatter in Python. Every line carries:
- `time`, `level`, `module`, `feature`, `event` (dotted name such as `claim.granted`)
- `correlation_id`
- `workspace_id`, `project_id` and `session_id` when known
- `duration_ms` for finished operations
- for errors, `error.code`, `error.message`, `error.stack` and the `cause` chain

**Project Scripts** (`scripts/*.mjs`) write their JSON lines through `scripts/log.mjs`. A script that runs once per CI step leaves out `feature` and `duration_ms`: the CI step names the feature and the run times it.

**One correlation id per action, end to end.** The CLI creates it and sends it as a header. The server, jobs, the Python worker and GitHub write-queue entries all log it. Every error a person sees shows it:

```
✖ Couldn't claim #42: it's already claimed by ana (Claude Code).   [CHUB_E_CLAIM_TAKEN]
  Correlation id 01JH… · details in ~/.chub/logs/2026-12-05.jsonl
```

**Where to log:**
- **At the boundaries:** every incoming request, tool call, hook, job start/end, outgoing call (GitHub, LLM, worker) and every error.
- **Not inside domain rules:** they return results or typed errors, and the boundary logs them.

**Errors:**
- **Typed, with a stable code** (`CHUB_E_*`, listed in `@chub/core`'s registry, `packages/core/src/errors/domain/error-registry.ts`), a plain message, and what to do next.
- **Never swallowed.** No empty `catch`, and no catch that neither logs nor rethrows with `cause` [CI].
- **The server never answers a bare 500.** Every error response carries its code and correlation id.

**Where logs go:**
- **Server and worker:** stdout, which Dokploy shows and keeps.
- **CLI:** `~/.chub/logs/YYYY-MM-DD.jsonl` (kept for 14 days). `chub doctor` bundles the recent logs, versions and config into one redacted file that can be attached to a bug.
- **Logs go through the redactor.** No Secret or token ever reaches a log [CI acceptance check: known test Secrets must never appear in any log].

## 5. When a test fails

Every failing acceptance or integration test leaves a **failure bundle** as a CI artifact, and its summary is printed in the test output:
- the scenario ID and the step that failed
- the server, worker and CLI log lines for the failing correlation id
- the database rows the scenario touched
- for browser tests, the Playwright trace and a screenshot

Bundles and Playwright traces are scanned for secrets, or redacted, before upload, and kept only briefly, because the repo is public (ADR 0024). An Agent fixing it starts from that bundle, not from guessing.

**Where it is.** The harness (`tests/acceptance/harness/`) writes each bundle to `test-results/failure-bundles/<scenario id>/`, with `/` in the ID written as `__` (for example `M0-13__AC2/`). A scenario run once per sandbox kind under `describeEachSandbox` (M0-14) gets the kind added, one bundle per run (`M0-14__AC1__org/`, `M0-14__AC1__personal/`): the harness adds the name of every `[variant]` describe around the test. Each bundle holds `summary.md` (scenario ID, failing step, error), `server.log.jsonl` and `cli.log.jsonl` (the lines carrying the scenario's correlation ids), `db/<table>.json` for every non-empty table of the file's database, and `trace.zip` plus `screenshot.png` when the scenario used `browser()`. Locally, open the folder. In CI, each acceptance shard uploads its bundles as the artifact `failure-bundles-<shard>`; download one with `gh run download <run-id> -n failure-bundles-<shard>`, and open a trace with `pnpm exec playwright show-trace trace.zip`.

## 6. Bugs

Every bug, whether found by a person or a test, follows Matt's `diagnosing-bugs` skill:
1. **Reproduce** it as a failing acceptance scenario, using the correlation id and the `chub doctor` bundle.
2. **Fix** it until the scenario passes.
3. **Keep** the scenario for good.

A bug fix without a reproducing scenario isn't done.

## 7. Done, and who decides

- **A Ticket is done when:**
  - CI is green on its integration-branch commit, including every one of its scenarios on the real image
  - its completion comment links that CI run
  - `scripts/close-ticket.sh` refuses to close it otherwise
- **A milestone is done when an automated gate passes, with no person involved:**
  1. The full acceptance suite passes on the milestone PR, including the live GitHub and live Agent runs.
  2. The PR merges, and release-please's Release PR merges, which cuts the release.
  3. The release is deployed to the Dokploy staging server.
  4. The milestone's **staging smoke scenarios** pass against the deployed staging URL. These are the same scenario format, written in the Spec, and they do what a person would do on staging.

  If any step fails, the release is rolled back on staging, and a bug issue (`ready-for-agent`, with the failure bundle) goes to the front of the queue for the autopilot. A rollback must leave a version that can start: migrations follow expand/contract, so the older image runs on the newer schema, or the database is restored from the snapshot taken before deploy. If the milestone PR had already merged, the Spec takes the `released-with-fixes` path (`working-on-tickets.md`, milestone lifecycle step 7).

Nothing is "released" until it has worked on a real deployment.
