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
| `scripts/next-ticket.sh` | the next Ticket: in the earliest open milestone, open, unassigned, not `ready-for-human`, and with no open blockers, in Spec order |
| `scripts/claim-ticket.sh <n>` | refuses if the Ticket is assigned or blocked; otherwise assigns you, adds `in-progress`, comments who/what/branch, then re-reads to catch a race |
| `scripts/close-ticket.sh <n> <commit> <summary-file>` | refuses unless each workflow's latest run on that commit is green; posts the completion comment with the CI run link, removes `in-progress` and closes the Ticket |

Run these instead of hand-written `gh` queries, so every Agent reads status the same way.

## The Ticket lifecycle

1. **Pick:** `scripts/next-ticket.sh`. Never start a Ticket the script didn't return, unless a person names it.
2. **Claim:** `scripts/claim-ticket.sh <n>` is your first write. If it refuses, pick again.
3. **Branch:** `ticket/<n>-<slug>` from the milestone's integration branch `milestone/<Mx>-<slug>`. M0's attended Tickets (see the milestone lifecycle) branch from `main` instead.
4. **Build:** follow the Ticket body and `CODING_STANDARDS.md`, with `tdd` at the named seam. Touch only what the Ticket lists. Each Ticket's ~90k tokens is its planning estimate; every Agent session has a hard cap of about 150k (ADR 0028). A Ticket that won't fit is split, not squeezed.
5. **Out-of-scope discovery:** create a new issue labelled `needs-triage` that says `Found while working on #<n>`, then carry on with your Ticket. Never widen it.
6. **Stuck:** comment what blocks you, swap `in-progress` for `ready-for-human`, and unassign yourself. Never leave a Ticket silently claimed. A hand-off notifies the owner but never stops the line: other Tickets carry on, and a stuck Ticket can be deferred to the next milestone.
7. **Retro:** before finishing, read `.agents/skills/retro/SKILL.md` and follow it on your own session. Don't load it with the Skill tool: the skill sets `disable-model-invocation: true`, so only a person typing `/retro` can start it. It looks for improvements to the Agent's **environment**: navigation pointers, missing automated checks, coding-standard rules, AGENTS.md bloat, expensive tool calls, no-op instructions and missing information. Post the findings as a comment on the Ticket. When no person is present, that comment is what the skill's step "present these candidates to the user" means: don't wait for an answer. Then route each one:
   - **mechanical** (a check a machine could run) → a `ready-for-agent` Ticket proposing the CI rule, never an Opportunity. This is the ratchet.
   - **judgement call** → a proposed change to `CODING_STANDARDS.md`
   - **navigation, information access or AGENTS.md** → a small two-way-door PR
   - **a missing term or decision** → GLOSSARY or an ADR, through grill-with-docs. This is the loop back to the start.

   Never fold retro changes into the Ticket's own PR.
8. **Finish:** the definition of done (`CODING_STANDARDS.md` §6) is met. Run `pnpm check:pr-title "<title>"` before opening the PR, and wait for every PR check to pass before merging: until M0-15a adds required checks, `main` is unprotected and auto-merge merges at once. Merge into the integration branch (or `main`, for M0's attended Tickets), then run `scripts/close-ticket.sh`. The completion comment says:
   - what was built, in one paragraph
   - the commit SHA on the integration branch (or `main`)
   - the acceptance scenario IDs that now pass, and the link to the green CI run (added by the script)
   - docs updated (GLOSSARY, ADR, LIFTED.md)
   - follow-up issues created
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
3. When every Ticket is closed, run `/code-review` on the integration branch, and fix its findings in one Ticket-less commit. Then run a **milestone retro** over the Ticket retros and the code-review findings, so patterns that repeat across Tickets get one fix.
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
7. **Released with fixes.** If the gate fails after the milestone PR merged, staging is rolled back, a `bug` labelled `ready-for-agent` with the failure bundle goes to the front of the queue, and the Spec gets the label `released-with-fixes` and stays open. It closes when a patch release with the fix passes the gate.
8. **Audit.** After every milestone and every new Spec, the automated audit runs (ADR 0029). Its findings are filed as bugs, Tickets or Opportunities.

The milestones run M0 … M10, then **M11 "Dogfood and v1"**, which starts once M10 is on staging. M11 switches chub's repo from the stop-gaps to the product, deletes the stop-gaps and cuts v1.0.0.

## The autopilot

Development runs unattended (ADR 0013). The **autopilot** is a set of GitHub Actions workflows that run Claude Code headless (`anthropics/claude-code-action`, pinned version), following exactly the lifecycle above:

1. **Pick and build.** It runs from `main` (see milestone lifecycle step 0), hourly, whenever a Ticket closes or a PR merges, and on demand. Each run takes up to *N* frontier Tickets (default 3) and claims each one as `autopilot`. Each Ticket gets its own job and its own fresh context, which builds it and opens a PR into the integration branch.
2. **Merge on evidence.** `merge-on-green` (`.github/workflows/merge-on-green.yml`, `scripts/merge-on-green.mjs`) runs after every PR check and every 15 minutes. A PR to `main` that is up to date and green on every PR workflow is squash-merged. A PR behind `main` gets its branch updated, a first failure is rerun once, and anything else (a second failure, a conflict, a one-way door) gets `ready-for-human` and a comment to the owner. No PR waits silently. A post-merge job closes the Ticket with `close-ticket.sh` and the CI link.
3. **Retry, then step aside.** A failed attempt is retried once, starting from the failure bundle. Infrastructure failures (usage limits, 429/529 errors, outages) aren't attempts: the job is retried later. After 2 real failures the Ticket is labelled `ready-for-human`, unassigned, gets a comment saying why, and the owner is notified. The autopilot moves on to other frontier Tickets, so one stuck Ticket never stops the line, and it can be deferred to the next milestone.
4. **Finish the milestone.** When a Spec's Tickets are all closed, it runs `/code-review`, fixes the findings, opens the milestone PR and runs the automated release gate (`verification.md` §7). If the gate passes, it closes the Spec and starts the next milestone. If it fails after the merge, it takes the released-with-fixes path (lifecycle step 7).
5. **Bugs first.** Open `bug` issues labelled `ready-for-agent` are picked before Tickets.
6. **Limits.** A daily cap on runs and model spend, which every Agent workflow records its cost against. When it's reached, the autopilot stops until the next day. The kill switch `CHUB_AUTOPILOT_ENABLED=false` stops it immediately; every workflow checks it first. Each Agent session is capped at about 150k tokens (ADR 0028). Jobs use standard GitHub-hosted runners within the free limits (ADR 0024).
7. **Merge danger.** Every PR is labelled `two-way-door` or `one-way-door`. Both auto-merge once green, but a one-way door first needs the extra automated gates in ADR 0013 (security review, migration rehearsal, gate self-test).
8. **Spec review.** A new Spec is reviewed by a fresh Agent before its first Ticket is claimed (ADR 0013).
9. **Retro after every Ticket, and after every milestone; ratchet; daily architecture pass:** see ADR 0013 and lifecycle step 7. Machine-checkable findings become `ready-for-agent` Tickets proposing new CI rules, never Opportunities.
10. **Evolution.** Regressions become `bug` issues and are fixed automatically. Improvements become `opportunity` issues and wait for a person's `approved` label (ADR 0018).

11. **Trusted input only.** Agents read only issues and comments whose `author_association` is OWNER, MEMBER or COLLABORATOR (ADR 0024).

**Where it lives (M0-15a).** All of it runs from `main`:

- `autopilot-ticket.yml` builds one Ticket: it checks the author is trusted, claims the Ticket as the machine user (`BOT_GITHUB_TOKEN`, `CHUB_AGENT=autopilot`), builds on `ticket/<n>-<slug>`, opens a PR into the integration branch and turns on auto-merge. A failed attempt leaves a `<!-- autopilot:attempt failed -->` comment and releases the claim. Run it by hand with `gh workflow run autopilot-ticket.yml -f issue=<n>` (add `-f effort=high` for a hard Ticket; the default is `medium`).
- `required.yml` is the one check the rulesets require, `required / all-checks`: it waits for every other check on the commit and fails if any failed.
- `autopilot-post-merge.yml` runs when `required` passes on an integration branch: it posts the Ticket retro on the build's session and closes the Ticket with `close-ticket.sh`.
- `autopilot-setup.yml` runs `scripts/autopilot-protect.sh`, which keeps the `main` and `milestone/**` rulesets (PR only, squash only, no force-push or deletion, `required / all-checks`).

People can still claim and build any Ticket by hand with the same scripts. The autopilot skips claimed Tickets.

## For people

- **What's done:** closed issues per Milestone, or `scripts/dev-status.sh`.
- **What's happening now:** open issues labelled `in-progress`.
- **What's next:** `scripts/next-ticket.sh`.
- **History:** `CHANGELOG.md` and the GitHub Releases.
