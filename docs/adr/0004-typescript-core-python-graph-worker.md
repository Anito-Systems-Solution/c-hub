# TypeScript core, one Python worker for the code graph

The server, capture client, MCP server and web UI are TypeScript (Node). Floorplan's JS copies over, and ai-memory's small reusable pieces (redaction patterns and their test vectors, event mapping, transcript parsers) are ported. Graphify's code extraction stays Python as a worker trimmed to TS/JS + Python, because its ~10k lines of resolution logic are the reason to use it at all.

## Considered Options

- **All Python.** Would mean porting Floorplan's 16k lines, and the UI would still be JS.
- **All TypeScript.** Would mean rewriting Graphify's resolvers: reinventing the part we want.
- **Rust (ai-memory's language).** We only want ai-memory's small pieces, not its runtime.
