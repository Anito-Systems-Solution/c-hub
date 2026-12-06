# Every Agent session has a hard cap of about 150k tokens of context

Long contexts make Agents slower, costlier and less reliable. So **every Agent session has a hard cap of about 150k tokens**. That covers people's sessions, autopilot jobs (builds, retries, retros, Spec reviews, the architecture pass) and audits.

**Each Ticket's ~90k figure is its planning estimate**, not its cap. A Ticket is sized so that one fresh session can build it in about 90k tokens, leaving about 60k headroom for retries, debugging and `/retro`. Work bigger than that is split into more Tickets, or, for audits, into more slices, each in its own fresh session.

**How an overrun is detected.** Each autopilot build writes an execution file (the Claude Code action's turn-by-turn log, with token usage per turn). After the job, a step reads it and records the session's peak context: the largest input, including cached tokens, of any turn.
- If the peak passes 150k, or the session compacted its context, chub emits a **`context_overrun` Signal** naming the Ticket, the workflow run and the peak.
- The Ticket's retro notes when a build went past its 90k estimate, so Ticket sizing improves over time.
- `context_overrun` Signals feed the evolution loop (ADR 0018). Repeats on similar Tickets point at Tickets that need splitting, or at docs that load too much.

**How sizing is enforced (#303).** Estimates run under real use, so a Ticket's estimate is multiplied by the measured ratio of real peak to estimate (2.3× on 2026-12-06, the median over 7 Tickets, kept as `SIZING_RATIO` in `scripts/agent-metrics/sizing.mjs`). The to-tickets skill splits any Ticket whose calibrated estimate passes 90k. `node scripts/agent-metrics/sizing.mjs --park` keeps one line on the parking issue listing the open Tickets that break the rule. The ratio is updated from the weekly scorecard's "Real peak ÷ estimate" figure.

## Considered Options

- **No cap, and rely on compaction:** rejected. Compaction loses detail without saying what it lost, and failures after compaction are hard to explain.
- **Make 90k the hard cap:** rejected. It leaves no room for a retry or a retro in the same session.

## Consequences

- Specs, Ticket templates and audit briefs state the cap and the estimate.
- A session close to the cap stops, writes a hand-off and leaves the rest to a fresh session, rather than compacting.
