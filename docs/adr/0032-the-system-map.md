# The system map: one checked picture of what is being built

Agents built **Tickets** without seeing the whole: what a component is, which **Tickets** build it, what it depends on and where its code goes were spread across `architecture.md`, the 12 **Specs**, the ADRs and `docs/requirements.md`, and they drifted apart. So **`docs/agents/map.json` is the shared picture of what is being built, and everything else must agree with it** (#282):

- **One map, made of Map components.** Each **Map component** has an id, a name, a layer, what it owns, its code paths, its upstream source, its **Tickets**, its dependencies, its ADRs and its requirements. `pnpm map` shows the whole map and `pnpm map <id>` one component; `pnpm map --ticket <n>` finds a **Ticket**'s component. `next-ticket.sh`, the **Autopilot**'s brief and the bug-fixer's brief carry it, so every build starts knowing where it fits.
- **`map.json` stores only what GitHub can't.** A component's milestone, **Spec** and status (`built`, `in progress`, `planned`) are computed from its **Tickets** on GitHub (milestone, sub-issue parent, state, assignee), never typed in.
- **`pnpm check:map` keeps every doc in sync both ways.** Every **Ticket** is in exactly one component and is a sub-issue of its own **Milestone**'s **Spec**; every ADR is cited by a component or listed in `cross_cutting_adrs`, and a superseded one can't be cited; every requirement that isn't dropped is delivered by a component, and the register agrees; `architecture.md` lists the same components; every new file under `apps/`, `packages/` or `workers/` is covered by some component's paths. It runs on every PR, hourly and on issue and milestone events, and when the map is out of sync it files, or updates, the one `bug` "The map is out of sync" with the exact mismatches.
- **The M4 Blueprint takes it over.** When the **Blueprint** exists, `docs/agents/blueprint.json` replaces `map.json`, and these checks move with it.

## Considered Options

- **Keep `architecture.md` as the only map:** rejected. Prose can't be checked against GitHub, so it drifted from the **Specs** and nobody noticed.
- **Store milestone and status in `map.json`:** rejected. A second copy of what GitHub already knows goes stale the moment a **Ticket** closes.

## Consequences

- A **Ticket** that adds code must update the map in the same PR, or `check:map` fails it. The to-tickets template carries a `Map:` line, and a new **Ticket** goes into its component's `tickets`.
- A new ADR must be cited in the map before it merges.
- Moving an issue between milestones or **Specs** on GitHub can turn the map red with no PR at all; the hourly run turns that into a `bug`.
