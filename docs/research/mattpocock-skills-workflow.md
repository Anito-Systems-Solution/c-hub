# Matt Pocock's engineering skills: how they use the tracker and docs (read 2026-12-05)

Source: `reference/mattpocock-skills` at `5da0a43`, `skills/engineering/`.

## The flow

```
grill-with-docs ─► to-spec ─► to-tickets ─► implement-spec ─► code-review ─► pr
  (grilling +       (spec as     (tracer-bullet   (frontier of      (Standards +   (PR body:
   domain-modeling:  a GitHub     sub-issues with  unblocked tickets, Spec axes, in  summary visual,
   GLOSSARY.md +     issue,       native blocked-  one implementer    parallel)       evidence,
   ADRs inline)      ready-for-   by edges,        subagent per                      merge danger)
                     agent)       ready-for-agent) ticket, own
                                                   worktree, tdd)
triage: state machine over issues (needs-triage → needs-info / ready-for-agent / ready-for-human / wontfix)
wayfinder: work too big for one session → a "map" issue plus decision tickets
improve-codebase-architecture / codebase-design: "deep modules", seams, HTML report → grill
```

## Facts that matter for chub

- **GitHub Issues are the tracker by default.** `setup-matt-pocock-skills` writes `docs/agents/issue-tracker.md` (operations via `gh`), `docs/agents/triage-labels.md` and `docs/agents/domain.md`, plus an `## Agent skills` block in CLAUDE.md or AGENTS.md. "Other" trackers are described in prose, so **a chub-flavoured tracker doc is a supported extension point.**
- **Spec template (to-spec):** Problem Statement, Solution, User Stories (a long numbered list), Implementation Decisions (no file paths), Testing Decisions (seams), Out of Scope, Further Notes. Labelled `ready-for-agent`.
- **Ticket template (to-tickets):** Parent, What to build (end-to-end behaviour), Acceptance criteria (checkboxes), Blocked by (native edges preferred). Each ticket is a vertical slice that fits one fresh context window. Wide refactors use expand–contract.
- **Claiming:** `gh issue edit <n> --add-assignee @me`. **Frontier:** open sub-issues with no assignee and no open blocker. Locally run agents all act as the same human, so this can't tell two of your agents apart (see `github-as-work-router.md`).
- **Triage roles:** categories `bug` and `enhancement`. States `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Every triaged issue has exactly one of each. Triage includes a **redundancy check** (is it already implemented?) and `.out-of-scope/*.md` (requests rejected before).
- **Domain docs live in the repo:** `GLOSSARY.md` plus `docs/adr/` at the root (or one per context, through `GLOSSARY-MAP.md`). Created lazily. ADRs only when hard to reverse, surprising and a real trade-off. Superseded ADRs are deleted, with git keeping the history. Specs live as **issues**, not files.
- **code-review** finds the spec through issue references in commit messages (`#123`, `Closes #45`). So linking commits to issues isn't optional.
- **implement-spec** saves exploration notes "in a directory outside the repo, accessible by all future subagents". That's a natural fit for chub's central store.
- **No changelog skill exists.**
