# One central team server, with thin capture clients

Every person's agents report to one self-hosted chub server. Each machine runs only a thin capture client: agent hooks that queue events locally while offline and redact secrets before anything leaves the machine. The same server serves agents (one MCP server) and humans (one web UI). It must also run on a single laptop for one person.

## Considered Options

- **Local-first, one daemon per machine, as in ai-memory.** Rejected: it can't answer "what are my teammates' agents doing" without a sync layer, and that's the core need.
