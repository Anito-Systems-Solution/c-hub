# Grilling, round 6 (2026-12-05): settled

Facts checked for this round:
- GitHub repo `anthonykewl20/c-hub`: public, empty, issues enabled.
- npm: `chub` is **taken** (an unrelated package, v1.35.0). `c-hub` and `@c-hub/cli` are free.

## Decision tree (last open branches)

```
K. Skills management
   ├ Q46 where a Workspace's Skills come from
   ├ Q47 Agent Definitions
   └ Q48 trigger tuning
L. Evals in practice
   ├ Q49 where eval cases live
   ├ Q50 where evals run, and who pays
   └ Q51 which Agent runs outcome evals
M. Personal notes ........ Q52
N. Name .................. Q53
O. End of grilling ....... Q54
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q46 | Where a Workspace's Skills come from | Three layers. (1) **Pinned packs**: upstream skill repos such as mattpocock/skills, pinned to a commit and updated only by a PR that bumps the pin. (2) **The Workspace skills repo**: the team's own Skills, chosen in Workspace settings. (3) **Project Skills** in a Project repo's `.agents/skills/`. When names clash, Project beats Workspace, and Workspace beats a pack. The learning loop never edits a pack: it proposes a Workspace-level override instead. `chub install` / `chub sync` writes the result to `.claude/skills/` and `.agents/skills/`, which together reach all three Agents. | **Yes** |
| Q47 | Agent Definitions | They're handled like Skills: the same three layers, the same distribution and the same change ledger. They're **not** an Improvement Target in v1, so the learning loop doesn't touch them. Where Codex and OpenCode read them from still needs a spike, and it goes in as its own Ticket. | **Yes** |
| Q48 | Trigger tuning | A change to a Skill's `description` is a Proposal like any other. It's judged only on trigger cases, and those include **every other Skill's** look-alike prompts, so one Skill can't win by stealing another's triggers. The Skill misfire detector (Q39) feeds it. | **Yes** |
| Q49 | Where eval cases live | In the same repo as their target, but outside the folder Agents load, so cases never reach an Agent's context. Skills: `evals/<skill>/` in the skills repo. Project Scripts: `evals/scripts/<script>/` in the Project repo. Each case is one file: prompt, starting state (a commit, or a fixture), checks, and whether it's held out. Baselines are kept in chub and in the PR that adopted them. | **Yes** |
| Q50 | Where evals run, and who pays | Evals run as a **GitHub Actions workflow in the target's repo**. chub pushes a `chub/proposal-<n>` branch and starts the workflow, the results come back to chub, and Approve opens the PR from that same branch. The Workspace pays: its model API key is stored as a repo secret, and chub never runs model calls on its own bill. Drafting Proposals uses one Workspace key kept encrypted on the chub server. Every Workspace has a **monthly budget cap**, and the loop pauses when it's reached. | **Yes** |
| Q51 | Which Agent runs outcome evals | A headless Agent: Claude Code (`claude -p`) by default, or Codex (`codex exec`) or OpenCode (`opencode run`) if the Workspace chooses. A Baseline is recorded per **target + Agent kind + model**, and scores are compared only within the same combination. Each case runs 3 times and its score is the pass rate, because Agents are not deterministic. | **Yes** |
| Q52 | Personal notes | Preferences that only one person showed (Q40) become **personal notes**. They're stored on the chub server and visible only to their owner, so this is the one exception to Q25. `chub sync` delivers them as a personal Skill in `~/.claude/skills/` and `~/.agents/skills/`, never into a repo. The owner can promote one to a team Proposal, which then needs the usual evidence. | **Yes** |
| Q53 | Name | The product is **chub**: in docs, in the UI, and as the CLI command. The repo is `c-hub`. Because `chub` is taken on npm, the npm package is `c-hub` with a `chub` binary (`npx c-hub install`), and the Docker image is `ghcr.io/<owner>/c-hub`. | **Yes** |
| Q54 | Ending grilling | If Q46–Q53 settle with nothing new, the frontier is empty. Then, **only after you confirm shared understanding**: (1) add the `c-hub` remote; (2) run setup-matt-pocock-skills (GitHub tracker, default triage labels, single-context domain docs); (3) first commit, then push to `main`; (4) run `/to-spec` to publish the Spec issue; (5) run `/to-tickets`; (6) clean up for Q32 by deleting `docs/grilling/`, `docs/design/` and `docs/archive/` in a PR that links the Spec. Steps 3–6 write to GitHub, and each needs your go-ahead. | **Yes** |
| Open | Deferred, recorded on purpose | Sad-path detection (Q8) waits for v2. Detecting Skill use in Codex and OpenCode needs a spike, which becomes a Ticket. | **Yes** |

## New scope added with this round

- **A central secrets vault.** Passwords, tokens and other private values kept in one secured place for a person or team. When an Agent needs a specific secret, it gets it from the vault. Researched before the questions are asked: see round 7.
