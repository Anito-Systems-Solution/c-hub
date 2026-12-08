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

The server reads `DATABASE_URL`, `CHUB_PUBLIC_URL`, `CHUB_MASTER_KEY` (32 bytes, base64), the GitHub App's OAuth client `CHUB_GITHUB_CLIENT_ID` and `CHUB_GITHUB_CLIENT_SECRET`, the App's `CHUB_GITHUB_APP_ID`, `CHUB_GITHUB_APP_PRIVATE_KEY` and `CHUB_GITHUB_WEBHOOK_SECRET` (its webhooks go to `POST /v1/github/webhooks`), and optionally `CHUB_PORT` (default 8080), `CHUB_LOG_LEVEL` (default `info`), `CHUB_GITHUB_API_URL` (default `https://api.github.com`) and `CHUB_GITHUB_WEB_URL` (default `https://github.com`). A bad value stops it with `CHUB_E_CONFIG_INVALID` naming the variables. `compose.yaml` sets dev-only values; never reuse its master key. Integration tests (`pnpm test`) need `DATABASE_URL` pointing at a Postgres 16 server with pgvector.

Each release publishes the server image as `ghcr.io/anito-systems-solution/c-hub` (tags `<version>`, `<major>.<minor>` and `latest`, for `linux/amd64` and `linux/arm64`) and the CLI as `c-hub` on npm, at the same version. To run a released image instead of building one:

```sh
docker pull ghcr.io/anito-systems-solution/c-hub:0.0.1
docker tag ghcr.io/anito-systems-solution/c-hub:0.0.1 chub-server:local
docker compose up -d --wait --no-build
```

`scripts/release-artifacts.sh dry-run` builds and checks both artifacts without publishing, as every PR's `release-dry-run` check does.

## Deploy

`compose.dokploy.yaml` runs chub on Dokploy, or on any Docker host with Dokploy's external network (`docker network create dokploy-network`). It has the `server` (the released image, no published ports; Dokploy's Traefik routes the domain to port 8080) and `postgres` (pgvector, with volumes `chub-pg-data` and `chub-pg-snapshots`). Everything comes from environment variables:

| Variable | What |
|---|---|
| `CHUB_VERSION`, `CHUB_IMAGE_OWNER` | the image `ghcr.io/<owner>/c-hub:<version>`, owner lower-cased |
| `CHUB_PUBLIC_URL`, `CHUB_MASTER_KEY` | the public `https://` URL; the 32-byte base64 master key |
| `POSTGRES_PASSWORD`, `DATABASE_URL` | the database password, an independent secret that never derives from the master key, and the URL built from it |
| `CHUB_GITHUB_APP_ID`, `CHUB_GITHUB_APP_PRIVATE_KEY`, `CHUB_GITHUB_WEBHOOK_SECRET`, `CHUB_GITHUB_CLIENT_ID`, `CHUB_GITHUB_CLIENT_SECRET` | the GitHub App |

Staging deploys on every release: `release-please.yml` calls `deploy-staging.yml` after both publish jobs, and `gh workflow run deploy-staging.yml -f version=<v>` redeploys by hand. `scripts/deploy-staging.sh <version>` drives Dokploy's API (`DOKPLOY_URL`, `DOKPLOY_API_TOKEN`, `DOKPLOY_PROJECT_ID`, `STAGING_DOMAIN`, `CHUB_STAGING_MASTER_KEY`, `CHUB_STAGING_POSTGRES_PASSWORD`, and the `TEST_APP_*` secrets): it creates the Compose app `c-hub-staging` and its domain when missing, takes a pre-deploy snapshot, deploys, waits for `/healthz` to report the new version, and points the test App's webhook at `https://<domain>/v1/github/webhooks`. `scripts/deploy-staging.sh plan --version <v>` prints the API calls it would make and changes nothing.

**Backups.** Before every deploy but the first, a Dokploy schedule on `postgres` runs `pg_dump -Fc` into `/snapshots/predeploy-<previous version>-<UTC time>.dump` and keeps the newest 3 (`deploy.snapshot_taken`; a failed one stops the deploy). A nightly schedule, `nightly-backup` at 03:00, writes `/snapshots/nightly-<date>.dump` and keeps 14 days.

**Restore.** Rolling back means deploying the previous version again: the expand/contract migrations keep the old release working on the newer schema. When that fails, restore a snapshot:

```sh
scripts/deploy-staging.sh restore-snapshot predeploy-0.0.1-20260101T000000Z.dump
```

It stops the server (`CHUB_SERVER_REPLICAS=0`), drops and recreates the database, runs `pg_restore --clean --if-exists`, starts the server and logs `deploy.snapshot_restored`. On a local stack, `restore-snapshot --local <file>` does the same with `LOCAL_COMPOSE` (default `docker compose -f compose.dokploy.yaml`).

**The master key.** Secrets in the Vault are encrypted with `CHUB_MASTER_KEY` (ADR 0008). Keep an offline copy: a database backup restores everything except the ability to read Secrets without it.
