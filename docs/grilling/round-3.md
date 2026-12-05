# Grilling, round 3 (2026-12-05): settled

Inputs:
- `../research/github-as-work-router.md`
- `../research/ai-memory-docs-and-changelog.md`
- `../research/mattpocock-skills-workflow.md`

## Decision tree (open branches)

```
F. Work-list
   ├ Q16 Work Item shape on GitHub (Spec / Ticket / board)
   ├ Q17 Names: Spec and Ticket vs Work Item
   ├ Q18 Readiness gate (what an agent may start on)
   ├ Q19 Claim protocol (chub lease ↔ GitHub)
   └ Q20 Who writes to GitHub (gh vs chub)
G. Central docs
   ├ Q21 Where each kind of doc lives
   └ Q22 How chub prevents duplicate and stale docs
H. Changelog
   └ Q23 Source and tool
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q16 | Work Item shape | Every Work Item is a **GitHub Issue**, in Matt's templates: a **Spec** (to-spec template) is the parent, its **Tickets** (to-tickets template) are sub-issues with native blocked-by. Issue types Bug, Feature, Task, Chore. Matt's triage labels. One **org-level Project board** across all repos. | **Yes** |
| Q17 | Names | **Work Item** stays the umbrella term (any issue chub tracks). **Spec** = a Work Item that describes a whole feature. **Ticket** = a Work Item that is one vertical slice of a Spec. Remove "ticket" from Work Item's _Avoid_ list. | **Yes** |
| Q18 | Readiness gate | Agents may start building only on Work Items labelled `ready-for-agent`. Unplanned Work Items (Q13) are created `needs-triage` with the first Prompt and the files touched; the agent is warned (not blocked, Q15) and the item goes to `/triage` later. | **Yes** |
| Q19 | Claim protocol | **chub holds the claim**: an atomic lease per Session, renewed by activity and released after 30 minutes of silence or at session end. chub mirrors it to GitHub (assignee = the human, status In progress, a `Claimed by` field = person / agent / Session). The "next ticket" query also skips tickets leased in chub. | **Yes** |
| Q20 | Who writes to GitHub | A chub-flavoured `docs/agents/issue-tracker.md` (Matt's supported "other tracker" route): **claim** and **create** go through `chub` commands (atomic lease; duplicate check before create); everything else stays plain `gh`. Webhooks keep chub's mirror current. | **Yes** |
| Q21 | Where docs live | Follow Matt's layout. Each repo holds its own canonical docs, reviewed in PRs: `README.md`, `GLOSSARY.md`, `docs/adr/`, `docs/research/`, `docs/agents/`, and `CHANGELOG.md` (generated). **Specs live as issues, not files.** Agent scratch notes go to chub's central store, never into the repo. "Centralized" = **one central index over all repos' docs + exactly one allowed place per kind**, not one folder outside the repos. | **Yes** |
| Q22 | Duplicate and stale docs | chub indexes every repo's docs. **Duplicates:** before an agent creates a doc, chub checks title and similarity (lifted from ai-memory's lint). **Stale:** each doc's source files are recorded automatically from the Session's Changes; on every push chub flags docs whose files changed (lifted from ai-memory's `check-diff`). **Sprawl:** an agent creating a `.md` outside the allowed places gets a warning. | **Yes** |
| Q23 | Changelog | Agents **never edit CHANGELOG.md**. Squash-merge; PR titles in Conventional Commits format, checked in CI; **release-please** writes CHANGELOG.md and the version. chub links each changelog line → PR → Ticket → Sessions, so every entry has Provenance. | **Yes** |
