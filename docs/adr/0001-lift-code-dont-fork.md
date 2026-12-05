# Lift code from upstreams; don't fork them

chub needs only part of what ai-memory, Graphify and Floorplan do, so we copy the specific implementation code each capability needs into chub's own source and don't fork or vendor whole projects. Each lifted file records its upstream path and pinned commit and keeps its license notice. That way upstream fixes can be compared later, and nobody rewrites what the upstreams already solve.

## Considered Options

- **Fork ai-memory as the core, with Graphify and Floorplan as worker processes** (design v2, in git history at `docs/design/system-design-v2.html`). Rejected: it inherits ai-memory's full feature set (~720k lines, 27 MCP tools, 118 migrations) and forces regular rebases against three fast-moving upstreams.
