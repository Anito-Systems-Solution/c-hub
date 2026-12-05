# chub's repo stays public, and its CI stays within GitHub's free limits

chub's repo **stays public**. Standard GitHub-hosted runners are free for public repos, so every CI job and autopilot workflow must stay inside the free limits. Nothing may need a paid plan or larger runners.

## The limits

Checked on 2026-12-05 against GitHub's docs: [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [Actions limits](https://docs.github.com/en/actions/reference/limits) and [artifact and log retention](https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization).

| Limit | Value |
|---|---|
| Cost of standard GitHub-hosted runners in a public repo | free; doesn't use the plan's included compute |
| Concurrent jobs, standard runners | Free (personal) 20, Pro 40, Free for organizations 20, Team 60, Enterprise 500 |
| Concurrent macOS jobs | 5 on Free, Pro and Team |
| Job execution time, GitHub-hosted | 6 hours per job |
| Workflow run time | 35 days per run, including waiting and approval time |
| Jobs per matrix | 256 per workflow run |
| Trigger events | 1,500 per 10 seconds per repo |
| Concurrency group queue | 100 jobs or runs per group |
| `GITHUB_TOKEN` API requests | 1,000 per hour per repo |
| Artifact storage | Free 500 MB, Pro 1 GB, Free for organizations 500 MB, Team 2 GB |
| Cache storage | 10 GB per repo, on every plan |
| Artifact and log retention, public repo | 90 days by default; settable from 1 to 90 days |

chub plans for the tightest case, the org Free plan: **at most 20 concurrent jobs across all workflows, and 500 MB of artifacts.**

## Rules

- **Standard runners only.** `runs-on` uses an allowed label: `ubuntu-latest`, `ubuntu-24.04`, `ubuntu-22.04`, `ubuntu-24.04-arm` or `ubuntu-22.04-arm`. Larger runners, macOS and Windows aren't used. Adding a label needs a new ADR.
- **Concurrency.** Every workflow sets a `concurrency` group. Matrix jobs set `max-parallel`, and acceptance shards plus the autopilot's parallel jobs stay under the 20-job budget together.
- **Short retention.** Every `actions/upload-artifact` step sets `retention-days` to **7 or less**. The repo's default retention is set to 7 days in the bootstrap.
- **Time.** Every job sets `timeout-minutes`, well under the 6-hour limit.

**CI check:** a workflow lint in the CI gates reads every file in `.github/workflows/` and fails when:
- a `runs-on` value isn't one of the allowed labels
- an `upload-artifact` step has no `retention-days`, or one above 7
- a job has no `timeout-minutes`
- a matrix has no `max-parallel`

## Public-repo hardening

Anyone on GitHub can open issues and comment on a public repo, and the autopilot's Agents read issues. So:
- **Agents act only on trusted authors.** The collect and brief steps keep only issue bodies and comments whose `author_association` is `OWNER`, `MEMBER` or `COLLABORATOR`. Everything else is dropped before the model sees it. Untrusted strings still reach shell steps only through `env:`.
- **Unplanned issues link to the Session.** When chub files an unplanned issue, it links to the Session in chub instead of copying the Prompts into the public issue.
- **Failure bundles and traces are scanned before upload.** Failure bundles, logs and Playwright traces go through a secret scan, with known Secret values redacted, before they are uploaded as artifacts. A hit fails the upload rather than publishing it.

## Considered Options

- **Make the repo private:** rejected. Private repos pay for runner minutes beyond the plan's allowance, and chub is meant to be open.
- **Larger or self-hosted runners for speed:** rejected. Larger runners cost money, and self-hosted runners on a public repo can be abused by fork PRs.

## Consequences

- PR checks are designed to hit their 15-minute target (ADR 0013) within 20 concurrent jobs.
- If GitHub changes these limits, this ADR and the lint's values are updated together.
