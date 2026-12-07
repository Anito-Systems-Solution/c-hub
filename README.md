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

**In development.** Progress, what's next and what's in progress: the [system map](https://anito-systems-solution.github.io/c-hub/) (what chub is made of and what's built, updated hourly), the repo's Milestones and Issues, or `scripts/dev-status.sh`.

## Start here

- `AGENTS.md`: the rules for every Agent and person working on chub
- `GLOSSARY.md`: domain language
- `CODING_STANDARDS.md`: the coding standards every change follows (enforced by CI and `/code-review`)
- `docs/agents/`: the architecture map, folder structure, verification and work-list rules
- `docs/adr/`: decisions
- `docs/research/`: facts about the upstream code

## Install the CLI

```sh
npm i -g c-hub                                   # installs the `chub` command (Node 22 or newer)
chub login --server https://chub.example.com     # prints a code and opens the browser to approve it
chub status                                      # the server, who you are, and this repo's Workspace and Project
chub logout                                      # removes the stored token
```

The token goes to the OS keychain; where there is none (a headless Linux box) it goes to `~/.chub/credentials.json` with mode 0600. Config and logs live in `~/.chub` (`CHUB_HOME` moves them); every error prints a correlation id and the log file to look in.

## Commands

```sh
scripts/dev-status.sh                 # milestone progress, work in progress, next Ticket
scripts/next-ticket.sh                # the next Ticket to work on
node scripts/verify-upstream-facts.mjs   # checks the upstream facts the design relies on (needs reference/)
docker compose up -d --wait           # starts the server and Postgres (needs only Docker)
curl localhost:8080/healthz           # {"status":"ok","version":"…","database":"ok"}, or a coded 503
pnpm check:migrations --base main     # migrations stay append-only and expand/contract
```

The server reads `DATABASE_URL`, `CHUB_PUBLIC_URL`, `CHUB_MASTER_KEY` (32 bytes, base64), the GitHub App's OAuth client `CHUB_GITHUB_CLIENT_ID` and `CHUB_GITHUB_CLIENT_SECRET`, the App's `CHUB_GITHUB_APP_ID`, `CHUB_GITHUB_APP_PRIVATE_KEY` and `CHUB_GITHUB_WEBHOOK_SECRET` (its webhooks go to `POST /v1/github/webhooks`), and optionally `CHUB_PORT` (default 8080), `CHUB_LOG_LEVEL` (default `info`), `CHUB_GITHUB_API_URL` (default `https://api.github.com`) and `CHUB_GITHUB_WEB_URL` (default `https://github.com`). A bad value stops it with `CHUB_E_CONFIG_INVALID` naming the variables. `compose.yaml` sets dev-only values; never reuse its master key.

Each release publishes the server image as `ghcr.io/anito-systems-solution/c-hub` (tags `<version>`, `<major>.<minor>` and `latest`, for `linux/amd64` and `linux/arm64`) and the CLI as `c-hub` on npm, at the same version. To run a released image instead of building one:

```sh
docker pull ghcr.io/anito-systems-solution/c-hub:0.0.1
docker tag ghcr.io/anito-systems-solution/c-hub:0.0.1 chub-server:local
docker compose up -d --wait --no-build
```

`scripts/release-artifacts.sh dry-run` builds and checks both artifacts without publishing, as every PR's `release-dry-run` check does. Integration tests (`pnpm test`) need `DATABASE_URL` pointing at a Postgres 16 server with pgvector.
