# Working on Tickets

How every Agent and person picks up, works on and finishes work on chub, so anyone can see at any moment what's **done**, what's **in progress**, what's **left** and what's **next**.

The work list is plain GitHub, driven by the Project Scripts below. chub's repo keeps using them until a chub server serves it: the control instance (ADR 0026), and the dogfood cut-over in M11 "Dogfood and v1". Staging never serves chub's own repo. When the cut-over happens, `chub` commands replace the scripts, and the rules stay the same.

## Where the status lives

GitHub is the only record. Nothing about status lives in files, chat or memory.

| Thing | On GitHub | Done means |
|---|---|---|
| Milestone | a GitHub **Milestone** (`M0 Foundations` … `M11 Dogfood and v1`) plus one **Spec** issue (label `spec`) | the milestone PR is merged to `main`, the release is cut and passes the staging gate, and the Spec is closed |
| Ticket | an issue (label `ticket`), a sub-issue of its Spec, with native **blocked-by** links | its work is merged into the milestone's integration branch (M0's attended Tickets: into `main`) with CI green, and the issue is closed with a completion comment |
| Overall | each Milestone's progress bar, and the `in-progress` label for what's happening now | — |

The repo now belongs to the org `Anito-Systems-Solution`, but the labels `spec` and `ticket` stay in place of issue types and org issue fields, so the same rules work on personal-account repos (ADR 0023, ADR 0014).

## The scripts (Project Scripts in `scripts/`)

| Script | What it does |
|---|---|
| `scripts/dev-status.sh` | done/total per milestone, the current milestone's open Tickets with who's on them, and the next Ticket |
| `scripts/next-ticket.sh` | the next Ticket: in the earliest open milestone, open, unassigned, not `ready-for-human`, and with no open blockers, in Spec order; then its map component |
| `pnpm map --ticket <n>` | the Ticket's component in the system map (`docs/agents/map.json`): its Tickets, dependencies and code paths |
| `scripts/claim-ticket.sh <n>` | refuses if the Ticket is assigned or blocked; otherwise assigns you, adds `in-progress`, comments who/what/branch, then re-reads to catch a race |
| `scripts/close-ticket.sh <n> <commit> <summary-file>` | refuses unless each workflow's latest run on that commit is green; posts the completion comment with the CI run link, removes `in-progress` and closes the Ticket |

Run these instead of hand-written `gh` queries, so every Agent reads status the same way.

## The Ticket lifecycle

1. **Pick:** `scripts/next-ticket.sh`. Never start a Ticket the script didn't return, unless a person names it.
2. **Claim:** `scripts/claim-ticket.sh <n>` is your first write. If it refuses, pick again.
3. **Branch:** `ticket/<n>-<slug>` from the milestone's integration branch `milestone/<Mx>-<slug>`. M0's attended Tickets (see the milestone lifecycle) branch from `main` instead.
4. **Build:** follow the Ticket body and `CODING_STANDARDS.md`, with `tdd` at the named seam. Touch only what the Ticket lists. Each Ticket's ~90k tokens is its planning estimate; every Agent session has a hard cap of about 150k (ADR 0028). A Ticket that won't fit is split, not squeezed.
5. **Out-of-scope discovery:** a real breakage (red CI on `main` or an integration branch, a crash, or wrong behaviour a user or test can see) becomes a new `bug` issue labelled `needs-triage` that says `Found while working on #<n>`. Anything else (style, docs wording, a check that could have caught something, a better way to build) is one checklist line on the parking issue #268 (ADR 0031): `gh issue comment 268 --body "- [ ] <finding> (found while working on #<n>)"`. Then carry on with your Ticket. Never widen it.
6. **Stuck:** comment what blocks you, swap `in-progress` for `ready-for-human`, and unassign yourself. Never leave a Ticket silently claimed. A hand-off notifies the owner but never stops the line: other Tickets carry on, and a stuck Ticket can be deferred to the next milestone.
7. **Retro:** before finishing, run `/retro` on your own session. It looks for improvements to the Agent's **environment**: navigation pointers, missing automated checks, coding-standard rules, AGENTS.md bloat, expensive tool calls, no-op instructions and missing information. Post the findings as a comment on the Ticket. Then add each finding worth keeping as one checklist line on the parking issue #268 ("Parked: build-system improvements (later list)"), never as a new issue or Ticket (ADR 0031): `gh issue comment 268 --body "- [ ] <finding> (retro of #<n>)"`. A person promotes items from it at milestone end, or when one starts blocking real work. The one exception is a real breakage (red CI, a crash, wrong behaviour a user or test can see): that is a `bug` issue.

   Never fold retro changes into the Ticket's own PR.
8. **Finish:** the definition of done (`CODING_STANDARDS.md` §6) is met. Run `pnpm check:pr-title "<title>"` before opening the PR, and wait for every PR check to pass before merging: until M0-15a adds required checks, `main` is unprotected and auto-merge merges at once. Merge into the integration branch (or `main`, for M0's attended Tickets), then run `scripts/close-ticket.sh`. The completion comment says:
   - what was built, in one paragraph
   - the commit SHA on the integration branch (or `main`)
   - the acceptance scenario IDs that now pass, and the link to the green CI run (added by the script)
   - docs updated (GLOSSARY, ADR, LIFTED.md)
   - follow-up issues created, and lines added to #268
9. **Chain to the next Ticket.** Attended sessions never wait for the owner between Tickets. Every decision is already in the Spec, the Tickets, `GLOSSARY.md` and `docs/adr/`, so a session never asks the owner in chat.
   - After `close-ticket.sh` (or after handing a stuck Ticket to `ready-for-human`, step 6), run `scripts/next-ticket.sh`.
   - If it returns a Ticket, call `t3_thread_launch` with this project and the prompt: "Work on the next chub Ticket in Anito-Systems-Solution/c-hub. Read AGENTS.md, docs/agents/sessions.md and docs/agents/working-on-tickets.md, then run `scripts/next-ticket.sh` and follow the Ticket lifecycle, including this chain step. Stay under 150k tokens." Then stop.
   - Something only the owner can do (a secret, an outside account, an approval) is a stuck Ticket (step 6): label it `ready-for-human`, comment exactly what is needed, and chain on. That label is the only way to reach the owner.
   - The chain ends when `next-ticket.sh` returns nothing, or when M0-15b is closed and the autopilot is live: from then on the autopilot picks every Ticket.
10. **Abandoned claims:** a claimed Ticket with no commits or comments for 24 hours may be reclaimed by a person. They comment, unassign, and it goes back to the frontier. The autopilot's dispatcher sweep does the same for its own stale claims. (After the M11 cut-over, chub's lease replaces this.)

A closed Ticket means "merged into the integration branch", not "on `main`". This is on purpose, so progress shows while a milestone is being built. Its Spec staying open says the milestone isn't released yet.

## The milestone lifecycle

0. **M0's attended Tickets merge straight to `main`.** GitHub runs `schedule`, `issues` and `workflow_run` triggers only from the default branch, so the autopilot can't start from an integration branch. M0-01, M0-02, M0-03, M0-12, M0-05, M0-13, M0-15a and M0-15b are built in the attended session, each as its own PR to `main` (ADR 0013). The rest of M0, and every later milestone, uses the integration-branch flow below.
1. The earliest open Spec is the **current milestone**. Its integration branch is created from `main` when its first Ticket is claimed.
2. `/implement-spec <spec>` runs the Ticket frontier. Each implementer follows the Ticket lifecycle above, and the merger closes each Ticket.
3. When every Ticket is closed, run `/code-review` on the integration branch, and fix its findings in one Ticket-less commit. Then run a **milestone retro** over the Ticket retros and the code-review findings, so patterns that repeat across Tickets get one line on the parking issue #268 (ADR 0031).
4. Open the milestone PR to `main`. Its squash commit is the PR title plus the PR body, and release-please turns each Conventional Commit paragraph of it into its own changelog entry. The exact format, proven by `M0-03/AC3` (fixture `tests/fixtures/gates/release/milestone-commit.txt`):

   ```
   feat(m0): foundations                    ← PR title: feat(<milestone>): <summary>

   Refs #1                                  ← first body line: Refs #<spec>, never Closes

   feat(server): health endpoint (#12)      ← then one paragraph per Ticket:
                                               <type>(<scope>): <summary> (#<ticket>)
   fix(cli): login timeout message (#15)

   feat(web): sign-in shell (#14)
   ```

   - `Refs`, not a closing keyword: the Spec stays open until the staging gate passes.
   - Every Ticket line is its own paragraph, with a blank line before it. Lines run together in one paragraph are not split.
   - The Ticket line's type picks its changelog section (`feat` → Features, `fix` → Bug Fixes, also `perf`, `refactor`, `docs`); the title itself is one more entry.
5. Merge with squash. **Releases are off until the app is built:** the release-please workflow and merge-on-green's Release PR merge only run when the repo variable `CHUB_RELEASES_ENABLED` is `true`, and the owner turns it on once development is finished. Until then, milestones finish without a release or a staging gate. Once it's on, release-please opens its Release PR, and merging that cuts the release: the next v0.0.x release (the first is v0.0.1; release-please runs pre-1.0 with `bump-minor-pre-major` and `bump-patch-for-minor-pre-major`, ADR 0027). v1.0.0 is cut at the end of M11.
6. The staging gate (`verification.md` §7) deploys the release and runs the smoke scenarios. When it passes, close the Spec with a comment linking the release. The next Spec's blocker is now closed, so it becomes the current milestone.
7. **Released with fixes.** If the gate fails after the milestone PR merged, staging is rolled back, a `bug` labelled `ready-for-agent` with the failure bundle is queued, and the Spec gets the label `released-with-fixes` and stays open. It closes when a patch release with the fix passes the gate.
8. **Audit.** After every milestone and every new Spec, the automated audit runs (ADR 0029). Its findings are filed as bugs, Tickets or Opportunities.

The milestones run M0 … M10, then **M11 "Dogfood and v1"**, which starts once M10 is on staging. M11 switches chub's repo from the stop-gaps to the product, deletes the stop-gaps and cuts v1.0.0.

## The autopilot

Development runs unattended (ADR 0013). The **autopilot** is a set of GitHub Actions workflows that run Claude Code headless (`anthropics/claude-code-action`, pinned version), following exactly the lifecycle above:

1. **Pick and build.** It runs from `main` (see milestone lifecycle step 0), hourly, whenever a Ticket closes or a PR merges, and on demand. Each run takes up to *N* frontier Tickets (default 3) and claims each one as `autopilot`. Each Ticket gets its own job and its own fresh context, which builds it and opens a PR into the integration branch.
2. **Merge on evidence.** `merge-on-green` (`.github/workflows/merge-on-green.yml`, `scripts/merge-on-green.mjs`) runs after every PR check and every 15 minutes. A PR to `main` that is up to date and green on every PR workflow is squash-merged. A PR behind `main` gets its branch updated, a first failure is rerun once, and anything else (a second failure, a conflict, a one-way door) gets `ready-for-human` and a comment to the owner. No PR waits silently. A post-merge job closes the Ticket with `close-ticket.sh` and the CI link.
3. **Retry, then step aside.** A failed attempt is retried once, starting from the failure bundle. Infrastructure failures (usage limits, 429/529 errors, outages) aren't attempts: the job is retried later. After 2 real failures the Ticket is labelled `ready-for-human`, unassigned, gets a comment saying why, and the owner is notified. The autopilot moves on to other frontier Tickets, so one stuck Ticket never stops the line, and it can be deferred to the next milestone.
4. **Finish the milestone.** When a Spec's Tickets are all closed, it runs `/code-review`, fixes the findings, opens the milestone PR and runs the automated release gate (`verification.md` §7). If the gate passes, it closes the Spec and starts the next milestone. If it fails after the merge, it takes the released-with-fixes path (lifecycle step 7).
5. **Tickets first, then bugs.** Frontier Tickets are picked first; open `bug` issues labelled `ready-for-agent` fill the slots left (ADR 0031). The exception is the sweep's `Integration branch <branch> is red` bug, which goes first because it blocks its milestone. A bug is built by the **bug-fixer** agent (`.claude/agents/bug-fixer.md`), not the Ticket brief: it reproduces the bug with a red loop, finds the root cause, fixes it behind a regression test and puts a root cause analysis in the PR body. If there's nothing to fix, it reports `already-fixed`, `duplicate`, `cannot-reproduce` or `needs-owner` as the attempt's reason. A queued bug without a milestone is built in the current one. A bug whose `## Where the code goes` names only machinery paths in backticks (`scripts/`, `.github/`, `.claude/`, `.agents/`, `docs/agents/`, `AGENTS.md`, `CLAUDE.md`, `CODING_STANDARDS.md`; `tests/` paths don't count either way) is built on `main` instead, and its PR merges there (ADR 0030); write that section when triaging a machinery bug. In a person's session, ask for the bug-fixer by name ("use the bug-fixer on #n").
6. **Limits.** A daily cap on runs and model spend, which every Agent workflow records its cost against. When it's reached, the autopilot stops until the next day. The kill switch `CHUB_AUTOPILOT_ENABLED=false` stops it immediately; every workflow checks it first. Each Agent session is capped at about 150k tokens (ADR 0028). Jobs use standard GitHub-hosted runners within the free limits (ADR 0024).
7. **Merge danger.** Every PR is labelled `two-way-door` or `one-way-door`. Both auto-merge once green, but a one-way door first needs the extra automated gates in ADR 0013 (security review, migration rehearsal, gate self-test).
8. **Spec review.** A new Spec is reviewed by a fresh Agent before its first Ticket is claimed (ADR 0013).
9. **Retro after every Ticket, and after every milestone; daily architecture pass:** see ADR 0013 and lifecycle step 7. Findings, machine-checkable ones included, go as checklist lines to the parking issue #268, never as new issues or Tickets (ADR 0031).
10. **Evolution.** Real breakages (red CI, a crash, wrong behaviour a user or test can see) become `bug` issues and are fixed automatically. Improvements become `opportunity` issues and wait for a person's `approved` label (ADR 0018).

11. **Trusted input only.** Agents read only issues and comments whose `author_association` is OWNER, MEMBER or COLLABORATOR (ADR 0024).

**Where it lives (M0-15a, M0-15b).** All of it runs from `main`:

- `autopilot.yml` is the dispatcher. It runs hourly, when an issue closes, when a PR merges into `milestone/**`, and on demand (`gh workflow run autopilot.yml`, optional `-f max=<n>`). It checks the kill switch, runs the sweep, checks the daily caps, selects a red integration branch's bug, then frontier Tickets, then other bugs, and starts one `autopilot-ticket` run per item (with `workflow_dispatch`, so each is its own run that the caps and the sweep can see). A retry runs at `high` effort, a first build at `medium`.
- `autopilot-pr-failed.yml` runs when `required / all-checks` fails on an autopilot PR from `ticket/*` or `bug/*`. It counts that as a failed attempt.
- `autopilot-ticket.yml` builds one Ticket: it checks the author is trusted, claims the Ticket as the machine user (`BOT_GITHUB_TOKEN`, `CHUB_AGENT=autopilot`), builds on `ticket/<n>-<slug>`, opens a PR into the integration branch and turns on auto-merge. A failed attempt leaves a `<!-- autopilot:attempt failed -->` comment and releases the claim. With `retry: true` and `pr: <n>` it continues that PR's branch, and its brief has the previous failure reason and the failed CI run's failure bundles. Its build runner has Postgres, uv, actionlint and Chromium ready, and the brief runs `pnpm check:all` before the PR. Publish applies the commits onto the commit Claude built on, with an App token that may push workflow changes. Run it by hand with `gh workflow run autopilot-ticket.yml -f issue=<n>` (add `-f effort=high` for a hard Ticket; the default is `medium`).
- `required.yml` is the one check the rulesets require, `required / all-checks`: it waits for every other check on the commit and fails if any failed.
- `autopilot-post-merge.yml` runs when `required` passes on an integration branch, or on `main` for the App's machinery-bug PRs: it posts the Ticket retro on the build's session and closes the Ticket with `close-ticket.sh`. It also closes any earlier merge that green commit contains whose own checks never passed (a newer push cancelled them), so a missed close waits only for the next green merge. Checks on pushes to `main` and `milestone/**` are never cancelled; only a PR's superseded runs are.
- `autopilot-setup.yml` runs `scripts/autopilot-protect.sh`, which keeps the `main` and `milestone/**` rulesets (PR only, squash only, no force-push or deletion, `required / all-checks`).

People can still claim and build any Ticket by hand with the same scripts. The autopilot skips claimed Tickets.

**Attempt markers.** The machine user leaves one comment per outcome on the Ticket. `scripts/autopilot.mjs attempts` counts them:

- `<!-- autopilot:attempt failed -->`, with `Reason:`, `PR: #<n>`, the run link, and what `autopilot.mjs failure-details` could read: the failing checks, the failed step and its last error lines. The retry's brief carries the whole comment (`autopilot.mjs previous-failure`). A real failure. The first makes the Ticket eligible again, and the retry continues on the same branch and PR. The second steps aside: `ready-for-human`, assigned to the owner, a comment that @mentions them with both reasons, and the PR becomes a draft.
- `<!-- autopilot:attempt infra next=<time> -->`: a usage limit, a 429 or 529, a GitHub outage, a lost runner, or a cancellation not caused by a timeout. It isn't an attempt. The Ticket waits until `next` (1, 2, 4 … up to 24 hours), and three in an hour pause the dispatcher until the next scheduled run.
- `<!-- autopilot:attempt conflict -->`: the sweep closed a PR that couldn't be updated and rebuilt the Ticket. The first doesn't count; a second does.

**The sweep.** Every dispatcher run starts with `autopilot.mjs sweep`, so nothing stays stuck:

- A claim with no live `autopilot-ticket` run is released, and the ended run is marked `infra` or `failed`.
- A green autopilot PR that has been behind or conflicting for over an hour gets its branch updated. If that conflicts, the PR is closed and the Ticket rebuilt (`conflict` marker).
- A red integration branch gets one `bug` + `ready-for-agent` issue, `Integration branch <branch> is red`. While it's red, that bug is the only item picked for the milestone.
- When `main` has commits the integration branch lacks, it opens one sync PR, `chore(sync): main into <branch>`, with auto-merge. Its head is a `sync/main-<sha>` branch, named for the main commit it carries, never `main` itself: `autopilot-ticket` runs dispatch at main, and their check runs would land on the sync PR. The head merges main into the integration branch with the last synced main commit as the merge base, since squashed syncs leave git's own merge base far behind (`scripts/autopilot-sync.mjs`, #273). Only a real conflict, where both sides changed the same lines, opens it with `ready-for-human` and a comment to the owner. To build a sync head by hand: `node scripts/autopilot-sync.mjs --dir . --base origin/<branch> --main origin/main --last-synced <sha> --branch sync/main-<sha7>`.
- While a milestone is open, only the machinery (the Autopilot, CI, Project Scripts, agent docs and retro fixes) goes straight to `main`. Product code always goes through the integration branch, so sync PRs stay small (ADR 0030).
- **Deferral.** A Ticket that has had `ready-for-human` for more than `AUTOPILOT_DEFER_AFTER_HOURS` with no owner action moves to the next milestone: off its Spec's sub-issues, first in the next Spec's, together with the open Tickets it blocks. The owner gets a comment. So a hand-off never stops the line or the release.

**Handing a stepped-aside Ticket back.** Fix what's needed (or leave a comment for the Agent), then remove `ready-for-human`, unassign yourself, and delete the Ticket's `autopilot:attempt` comments. The next dispatcher run picks it up as a first build. To keep its PR, mark the PR ready for review again; otherwise close it.

**Caps and settings** are repository variables (Settings → Secrets and variables → Actions → Variables). An unset variable uses its default.

| Variable | What it does | Default |
|---|---|---|
| `CHUB_AUTOPILOT_ENABLED` | The kill switch: anything but `true` stops every autopilot workflow | off |
| `AUTOPILOT_DAILY_RUN_CAP` | `autopilot-ticket` runs started per UTC day | 40 |
| `AUTOPILOT_DAILY_SPEND_CAP_USD` | Model spend per UTC day, summed from the `autopilot-cost` artifacts | 25 |
| `AUTOPILOT_MAX_PARALLEL` | Most Ticket jobs one dispatcher run starts | 3 |
| `AUTOPILOT_DEFER_AFTER_HOURS` | Hours a `ready-for-human` Ticket waits before it's deferred | 24 |
| `AUTOPILOT_OWNER` | The GitHub login that stepped-aside Tickets go to and that gets @mentioned | the repo owner |

When a cap is reached, the dispatcher writes `autopilot.cap_reached` to its run summary and stops until the next UTC day. When the kill switch is off, it writes `autopilot.disabled` and stops.

## For people

- **What's done:** closed issues per Milestone, or `scripts/dev-status.sh`.
- **What's happening now:** open issues labelled `in-progress`.
- **What's next:** `scripts/next-ticket.sh`.
- **History:** `CHANGELOG.md` and the GitHub Releases.
