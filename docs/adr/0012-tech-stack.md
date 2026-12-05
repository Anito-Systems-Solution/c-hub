# Tech stack

- **TypeScript side:**
  - Node 22 LTS, pnpm workspaces, TypeScript strict (ESM)
  - Fastify for HTTP, Kysely with plain SQL migrations
  - pg-boss for jobs, so the queue lives in Postgres
  - the official MCP TypeScript SDK, Octokit with a GitHub App
  - React + Vite for the web UI, Vitest and Playwright for tests
- **Python side:** Python 3.12 with uv, pytest, tree-sitter 0.25 and networkx, used only for the graph worker (ADR 0004).
- **Database:** PostgreSQL 16 with pgvector and pg_trgm (ADR 0006).

Every choice favours the most common, best-typed option that Agents write reliably. None of them adds a second datastore.

## Considered Options

- **Bun:** rejected, because it's less proven for a server that other teams self-host.
- **Prisma:** rejected. It hides SQL and handles row locks and LISTEN/NOTIFY poorly. Drizzle was the runner-up.
- **BullMQ:** rejected, because it needs Redis.
- **Next.js:** rejected. The server is Fastify, so Next's server rendering and routing would go unused.
- **Express:** rejected, because it's older and weaker on typing. Hono was the runner-up.
