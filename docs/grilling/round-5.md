# Grilling, round 5 (2026-12-05): settled

Inputs:
- `../research/skills-and-self-improvement-code.md`
- `../research/self-improving-agents-hermes-dream-rsi.md`
- ai-memory's Projects and Learning review screens (owner screenshot)

## Decision tree (open branches)

```
I. Tenancy ................. Q37 Workspace / Project
J. Learning loop
   ├ Q38 what it may change (targets)
   ├ Q39 how it finds opportunities (detectors)
   ├ Q40 how much evidence before proposing
   ├ Q41 eval suite per target
   ├ Q42 where eval cases come from
   ├ Q43 the proof gate
   └ Q44 review flow (Learning Review → PR)
   Names ................... Q45
Later: skill sources per Workspace (needs Q37); trigger tuning (needs Q41)
```

## Questions

| # | Question | Recommendation | Answer |
|---|---|---|---|
| Q37 | Workspace and Project | Like ai-memory. A **Workspace** is one team using chub, linked to the GitHub org or account where chub's GitHub App is installed. A **Project** is one codebase, i.e. one GitHub repo, identified by its git remote. Sessions, Work Items, Blueprint, Health and Project Scripts belong to a Project. A product made of several repos is several Projects in one Workspace. | **Yes** |
| Q38 | What the loop may change | Four kinds of **Improvement Target**: (1) **Skills**; (2) **Project Scripts**: a repeated ad-hoc script promoted to one canonical script in the Project's repo (the Laravel e2e case); (3) **agent instructions** in AGENTS.md / CLAUDE.md (navigation, "read test logs after a failing run"); (4) **deterministic checks** (lint, CI), per Matt's retro rule that mechanical mistakes get a check, not a sentence. Never model weights; never chub itself. v1 ships (1) and (2). | **Yes** |
| Q39 | How it finds opportunities | Deterministic **detectors** over recorded tool calls; an LLM only drafts the Proposal. v1 detectors: **Reinvented script** (similar throwaway scripts across Sessions); **Missed evidence** (a command failed with output or log files the Agent never read before editing code); **User correction** (ai-memory's rule: the user's own words, generalizes beyond the task); **Repeated tool failure** (the same command failing again and again); **Skill misfire** (a Skill used and then corrected, or a matching Skill not used). | **Yes** |
| Q40 | Evidence before proposing | At least 2 separate Sessions for a Project-level change; at least 2 different people for a Workspace-wide Skill change. One person's preference stays a personal note, never a team rule. | **Yes** |
| Q41 | Eval suite per target | Every Skill and Project Script has an **Eval Suite** next to it in its repo: cases of (prompt + starting repo state + checks). Two kinds of case: **trigger** (does this prompt pick this Skill, and do look-alike prompts *not*?) and **outcome** (did the work succeed?). Deterministic checks first (tests pass, script exits 0, files changed as expected); an LLM judge only where nothing deterministic exists. The **Baseline** is the suite score recorded for the current version. A target with no Eval Suite can't be improved by the loop: changes to it stay manual. | **Yes** |
| Q42 | Where eval cases come from | Mined from recorded Sessions: the ones that went well and the ones the user corrected. A human approves each new case. A held-out share of cases is never shown to the proposal step, so it can't overfit. | **Yes** |
| Q43 | The proof gate | A Proposal reaches review only if (a) it beats the Baseline on the held-out cases by a minimum margin, (b) no previously passing case now fails, (c) it passes static limits (size, growth, stays on purpose) and a guard scan (shell commands, secrets, config writes, prompt-injection patterns). Ties keep the current version. | **Yes** |
| Q44 | Review flow | chub's **Learning Review** screen (like ai-memory's) lists Proposals: diff, Baseline versus new score per case, and the evidence Sessions. **Approve** makes chub open a PR to the right repo (skills repo or Project repo) with all of that in the body; merging the PR is the adoption, and the new score becomes the Baseline. **Reject** records the reason, and the loop won't propose the same thing again. | **Yes** |
| Q45 | Names | **Workspace**, **Project**, **Improvement Target**, **Project Script**, **Eval Suite**, **Baseline**, **Proposal**, **Learning Review**. The whole mechanism is the **learning loop**; avoid "self-evolution" and "auto-improve" in the product. | **Yes** |
