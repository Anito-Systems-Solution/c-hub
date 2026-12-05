# Grilling, round 2 (2026-12-05): settled

## New scope added by the owner after round 1

- **Central work-list, the "work router".** All work and to-dos, whoever does it (human or agent), are recorded in one place, so two agents (or an agent and a teammate's agent) never start on the same bug or file without knowing. GitHub is the candidate; the owner asked for a researched recommendation on how best to use it.
- **Central docs.** ADRs, design docs and other agent-written docs live in one central place, with no duplicates and no stale copies. The owner believes ai-memory already handles this; that's being checked.
- **Central changelog.** One CHANGELOG, kept accurate.

## Decision tree (open branches)

```
E. Language and how code is lifted ...... Q11, Q12          (round 2)
F. Work-list
   ├ what a work item is, and its tie to Sessions ... Q13  (round 2)
   ├ how clashes are detected .................. Q14       (round 2)
   ├ warn or block ............................. Q15       (round 2)
   └ GitHub primitives and claim protocol ...... round 3 (needs the GitHub research)
G. Central docs: where they live, dedup, staleness ... round 3 (needs the ai-memory check)
H. Changelog: source and tool ...................... round 3 (needs the GitHub research)
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q11 | Language | TypeScript (Node) for the server, capture client, MCP server and web UI. Floorplan's JS (viewer, scanner, health checks) copies over directly. ai-memory's small pieces (redaction patterns plus test vectors, event mapping, transcript parsers) are ported to TS; the hook scripts are reused unchanged. Graphify's trimmed TS/JS + Python extraction (~8–12k lines) stays **Python** as a worker that outputs graph JSON. Two languages, not three. | **Yes** |
| Q12 | How lifted code is tracked | Copied into `src/` next to chub's own code. Each lifted file has a header (upstream repo, path, commit, license), and one `LIFTED.md` ledger lists everything lifted, so upstream fixes can be compared later. | **Yes** |
| Q13 | Work Item and Session | New term **Work Item**: one unit of planned work that the team tracks centrally. Every **Session** belongs to exactly one Work Item. If an agent starts with none, chub creates an "unplanned" Work Item from its first Prompt, so no work is ever invisible. | **Yes** |
| Q14 | How clashes are detected | Two layers. (1) **Claims**: the Work Item says who's on it. (2) **Live overlap**: chub sees, in real time, which files and Blueprint parts each active Session is changing, and flags two active Sessions touching the same ones. It catches clashes even when nobody claimed anything. | **Yes** |
| Q15 | Warn or block | v1 **warns, doesn't block**. At session start the agent is told what's in progress on that repo, and before it edits a file another active Session is changing, it's told who and why. Blocking can be added later per repo. | **Yes** |

## Also decided with this round

- Adopt the engineering skills from [mattpocock/skills](https://github.com/mattpocock/skills) as the team workflow. A Work Item must carry complete details, produced through grill-with-docs, to-spec and to-tickets, then built with implement-spec and checked with code-review (plus domain-modeling, codebase-design and improve-codebase-architecture).
