---
name: implement-spec
description: "Implement the result of /to-spec and /to-tickets in code."
disable-model-invocation: true
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Every hand-off follows [`docs/agents/delegation.md`](../../../docs/agents/delegation.md): a brief of goal, paths, checks (one must fail first), at most 20 turns and what's out of bounds; a report of at most 12 lines plus the shared notes path `$TMPDIR/ticket-<n>-notes.md`. Every subagent starts fresh: when one fails, start a new one with only the failed checks, at most 2 rounds. At most 4 run at once.

Communicate through **context pointers**: to the spec, tickets, the notes file, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use the `explorer` agent for any exploration the tickets need: relevant codebase files or external documentation. It writes its notes to the shared notes file outside the repo, so **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and tickets.

4. Use a fresh **implementer subagent** (a `general-purpose` agent with the delegation brief) for each ticket, each in its own worktree (`isolation: "worktree"`) on its own branch. Each implementer subagent:
   - confirms its worktree is based on the integration branch before starting, and resets onto it if not;
   - calls the Skill tool with `tdd` to build the ticket;
   - merges the integration branch tip into its own branch before reporting done;
   - lists under **Decided without asking** what it chose alone, and hands back anything past the delegation decision limits.

5. Once an **implementer subagent** completes, merge its work to the integration branch with a `clerk` agent. After each wave of merges, run one `checker` agent on the merged tickets' "Done when" lists.

6. If this changes the **frontier** of available tickets, kick off more **implementer subagents** to work on the new tickets. This allows for maximum concurrency.

7. Once all tickets are complete, call the Skill tool with `code-review` on the integration branch. Fix all issues raised by the code review in a single fresh **implementer subagent** whose brief carries only the review's findings.

8. If a draft PR exists, rewrite its body (keeping the closing references), comment the code review's reports on it and mark it ready for review. Otherwise, resolve each ticket the way the issue tracker closes work, and report the integration branch.

9. Clean up all **implementer subagent** worktrees.
