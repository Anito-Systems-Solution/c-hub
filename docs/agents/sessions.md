# Sessions: the 150k cap and handing off

Every Agent session on chub has a hard cap of about **150k tokens** of context (ADR 0028), and that includes attended sessions, autopilot jobs and audits. Past that point the model leaves its smart zone. A Ticket's ~90k figure is its planning estimate, which leaves headroom under the cap.

## Today: attended sessions (T3 Code / Claude Code)

1. **Plan in slices.** Before the first big read, split the work into areas. Give each area to a fresh sub-agent with a short brief, and keep only its conclusion. Each sub-agent works under the same 150k cap. Don't read every file or issue yourself. Brief, limit and never resume them as [`delegation.md`](delegation.md) says.
2. **Watch the meter.** The context meter hook (`scripts/hooks/context-meter.mjs`, registered in `.claude/settings.json`) reads your context after every tool call. At **110k** it tells you to finish the step you're on and hand off; at **140k**, to hand off now. Do what it says, and don't start a new slice. `/context` or T3 Code's meter shows the same number.
3. **Never poll.** To wait on CI or a PR, watch the PR and end the turn; you're woken when it changes. Don't `sleep`, loop on `gh run view`/`gh pr checks`, use `gh run watch`, or re-check a background task's status. Polling turns re-send the whole context every time and were 8% of main-thread spend in the 2026-12-06 baseline (#297).
4. **Write the handoff into the GitHub issue you're working on**, as a comment headed `## Handoff`. Keep no local draft files.
   - **Done:** what changed, with commit SHAs and the issue numbers touched.
   - **In flight:** anything half-done, and how to finish or undo it.
   - **Next:** the remaining steps, in order, each small enough for one slice.
   - **Gotchas:** decisions made, surprises, and things not to redo.

   The next session reads the latest one with:

   ```sh
   gh issue view N --repo Anito-Systems-Solution/c-hub --json comments \
     --jq '[.comments[] | select(.body | startswith("## Handoff"))] | last | .body'
   ```
   Then post this session's metrics record on the same issue:

   ```sh
   node scripts/agent-metrics/post.mjs --issue N --step handoff
   ```

   It finds the session's own transcript (`$CLAUDE_CODE_SESSION_ID`) and posts a hidden `<!-- agent-metrics {json} -->` record with a 3-line summary, which the weekly scorecard reads. `close-ticket.sh` posts one by itself. Without `--issue` it only prints the record, marked `unattributed`.
5. **Launch the next session yourself.** In T3 Code, call `t3_thread_launch` with this project and a short prompt: "Continue issue #N in Anito-Systems-Solution/c-hub. Read the latest `## Handoff` comment on #N, and docs/agents/working-on-tickets.md if #N is a Ticket. Stay under 150k tokens." AGENTS.md is loaded by itself, so no prompt or brief tells an agent to read it. Outside T3 Code, tell the owner the exact prompt to paste into a fresh session.
6. **Stop.** Do no more work in the old session after launching the new one.

The project settings also deny reads that only burn context or risk work: `pnpm-lock.yaml`, `.env*`, `node_modules/`, `dist/`, `coverage/`, plus `git push --force` and `git reset --hard`. Deny rules hold in every permission mode, bypass included. They also turn off the `Artifact` and `Workflow` tools (plus `enableArtifact: false`), so chub sessions and their sub-agents don't carry them. Their definitions were about 14k of every turn's starting context (headless `/context`: 29.9k before, 15.6k after, #308). Chub work doesn't publish pages, and workflows run only when the owner asks for one.

Finishing a Ticket works the same way without a Handoff comment: the closed Ticket's completion comment is the record, with the session's metrics record posted after it by `close-ticket.sh`, and the session chains to the next Ticket (`working-on-tickets.md`, step 9).

## Long term: the autopilot

The autopilot (M0-15a/b) makes this structural. Every Ticket runs as its own fresh job, so no session grows past one Ticket's budget. Each build's execution file records its peak context. The `context_overrun` check (ADR 0028, and the stop-gap audit workflow under ADR 0029) flags any job that went over 150k or compacted, with a `<!-- autopilot:context_overrun -->` comment on the Ticket (peak, estimate, run link), and that Ticket gets split before it runs again. The numbers sit in the build's `autopilot-cost` artifact (`cost.json`, written by `scripts/agent-metrics/record.mjs`).
