# PostgreSQL everywhere, including a single laptop

chub stores everything in PostgreSQL. Its row-level locks make **Claims** atomic, LISTEN/NOTIFY pushes live clash warnings to agents, and pgvector backs the duplicate-doc check. A single person runs the same stack through Docker Compose.

## Considered Options

- **SQLite with one writer** (ai-memory's model). Rejected: it would mean a second storage engine to build and test for team mode, and no built-in push notifications or vector search.
