# GitHub as the central work-list (researched 2026-12-05)

Web research against docs.github.com and the GitHub changelog. Links are inline. Features marked *preview* can still change.

## The headline facts

- **GitHub has no atomic "claim" (compare-and-set) for issues.** Adding an assignee appends to the list, and label or field writes overwrite. Two agents can both "win" a claim. **The lock has to live in chub; GitHub only shows the result.**
- **Locally run agents (Claude Code, Codex CLI, OpenCode) act under their human's token.** GitHub sees one person, not which agent, so claiming by assignee can't tell your three agents apart. Hosted coding agents are the exception: Copilot, and the Claude and Codex coding agents in preview, are GitHub Apps that can be assigned ([docs](https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/about-third-party-coding-agents)).
- **Search is eventually consistent, with incidents on record.** Never decide "is anyone on this?" with search. Read the issue directly, or ask chub.
- **Secondary write limits are about 80 content-creating requests per minute and 500 per hour, per user or app** ([docs](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). Many agents under one human can hit them. Route writes through a queue in chub that uses a **GitHub App** identity.

## The primitives

| Primitive | Status | Use |
|---|---|---|
| Issues | GA | **The Work Item**: number, type, assignees, fields, status, sub-issues, dependencies, linked branches and PRs, webhooks |
| Issue fields (Priority, Effort, dates, plus up to 25 custom per org) | GA 2026-07-02 ([changelog](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available)) | `Claimed by`, `Claim expires`, `Area` |
| Issue statuses (Backlog → Todo → In progress → In review → Done / Not planned / Duplicate), with automatic transitions | *preview* 2026-11-23 ([changelog](https://github.blog/changelog/2026-11-23-issue-statuses-and-repository-boards-are-in-public-preview)) | Lifecycle |
| Issue types (Task, Bug, Feature, up to 25, set at org level) | GA ([docs](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-types-in-an-organization)) | Kind of work |
| Sub-issues (100 per parent, nested 8 deep) | GA ([docs](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues)) | Breaking work down |
| Dependencies (blocked by / blocking) | GA 2025-08-21 ([changelog](https://github.blog/changelog/2025-08-21-dependencies-on-issues/)) | Order of work |
| Projects v2 (org level, 50k items, 50 fields) | GA | One board across every repo |
| Draft items, Discussions | — | **Not** work items: drafts have no repo, number, branch or webhooks; Discussions have no assignee or status |
| Linked branches (`createLinkedBranch`, `gh issue develop`) | GraphQL; the UI is in preview | Branch `N-slug` linked to issue N |
| Closing keywords (`Fixes #N`) → `closingIssuesReferences` | GA | Linking a PR to its issue |
| Duplicate detection | *preview*, UI only, up to 3 suggestions ([changelog](https://github.blog/changelog/2026-06-18-duplicate-detection-and-issue-fields-mcp-support-for-github-issues/)) | Not enough on its own |
| GitHub MCP server (`issues`, `projects`, sub-issue, field and dependency tools; `--read-only`, `--lockdown-mode`) | GA ([repo](https://github.com/github/github-mcp-server)) | Agents reading GitHub |

**Webhooks for mirroring** ([docs](https://docs.github.com/en/webhooks/webhook-events-and-payloads)):
- `issues`: assigned, labeled, typed, field changes, `status_changed`
- `sub_issues`
- `issue_dependencies`
- `projects_v2_item`: org webhooks only, in preview
- `pull_request`, `create`/`delete`, `push`

Delivery isn't guaranteed, so reconcile periodically.

## Changelog options

| Tool | How it works | Fit for many agents |
|---|---|---|
| **release-please** | Reads Conventional Commit titles after squash-merge. A bot keeps a "Release PR" that updates CHANGELOG.md and the version. | **Best: agents never touch CHANGELOG.md** |
| Changesets | Each PR adds a `.changeset/*.md` | Every agent has to remember it, so CI has to enforce it |
| git-cliff | Builds the changelog from commit history in CI | Fine; relies on commit discipline |
| `.github/release.yml` auto notes | Groups merged PRs by label | Release page only, not a CHANGELOG file |

## Recommended split

**GitHub, the record people see:**
- one org Project v2 across repos
- Issues are the only Work Items
- types Bug, Task, Feature, Chore
- sub-issues and blocked-by
- native status, plus `Claimed by` and `Claim expires` fields
- branches `N-slug`, PRs say `Fixes #N` (enforced in CI)
- squash-merge with Conventional Commit PR titles, and release-please owns CHANGELOG.md

**chub, where the lock and live coordination are:**
- the atomic claim lease (time limit plus heartbeat tied to a Session)
- per-agent identity
- live detection of overlapping files and parts
- a webhook mirror plus reconciliation
- a throttled write queue under a GitHub App identity
- a duplicate check before any issue is created
- the Session → Work Item → branch → PR graph
