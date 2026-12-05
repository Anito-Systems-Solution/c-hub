# Self-improving agents: Hermes Agent and DREAM-RSI (researched 2026-12-05)

The pattern both share: **a separate improvement step, plus a fixed check a change must pass before it's kept.** Repos were cloned read-only for this research (hermes-agent at 2026-12-04, hermes-agent-self-evolution at 2026-06-17, dream-rsi at 2026-10-08).

## Hermes Agent (Nous Research)

**What it is.**
- **hermes-agent.ai is an unaffiliated fan site** (it says so). It promotes a hosted service, and the blog post explains no mechanism.
- The real project is [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent): a full agent runtime in Python, MIT licensed, very active, still version 0.0.0.
- **It's its own agent, not something that runs inside Claude Code, Codex or OpenCode.**

**How the main loop improves itself.** It edits skills and memory files; the model itself never changes. It has no checks.

- **Background review** (`agent/background_review.py`):
  - **When:** memory every 10 user turns, skills every 15 tool-calling iterations.
  - **How:** a forked copy of the agent replays the conversation and patches skills.
  - **Order of preference:** the skill loaded this session, then a broad existing skill, then a support file, then a new broad skill.
  - **Its prompt pushes action:** "A pass that does nothing is a missed learning opportunity."
  - **Guards:** it must re-read a skill before writing to it, and it skips skills that are locked.
  - **No evals, no tests, no human review. Writes go straight to disk.**
- **Curator** (`agent/curator.py`, every 7 days when idle):
  - Lifecycle: active, then stale after 14 days, then archived after 30.
  - It only touches skills an agent created (`tools/skill_provenance.py`).
  - It archives and never deletes. Pinned skills are exempt.
- **Undo:**
  - a tar.gz snapshot before each pass, and a restore is itself undoable (`curator_backup.py`);
  - a per-change ledger storing before and after contents by SHA-256, with per-edit rollback (`tools/skill_ledger.py`);
  - usage counts kept outside SKILL.md (`tools/skill_usage.py`);
  - a static scan of third-party skills (`tools/skills_guard.py`).

**The add-on with real checks: [hermes-agent-self-evolution](https://github.com/NousResearch/hermes-agent-self-evolution)** (offline).

How a run works:
1. DSPy + [GEPA](https://github.com/gepa-ai/gepa) read execution traces and work out why runs failed.
2. They propose targeted edits to a SKILL.md.
3. An LLM judge scores the variants against an eval set.

Required checks before a variant can be kept:
- the full test suite passes
- the skill stays at 15KB or less, with a cap on how much it can grow
- the skill keeps its structure
- the skill doesn't drift from its purpose
- **the best variant goes out as a PR for human review, never as a direct commit**

Status: only Phase 1 (editing SKILL.md) is built. A run costs about $2–10.

Licensing: the README says MIT, but **the repo has no LICENSE file**, and one optional dependency (Darwinian Evolver) is AGPL.

`evolution/core/external_importers.py` already turns Claude Code history (`~/.claude/history.jsonl`) and Copilot sessions into eval data.

## DREAM-RSI (Google Research)

**What it is.** Research code for *Dream-RSI: Recursive Self-Improvement through Evolving Worlds* ([arXiv:2609.14858](https://arxiv.org/pdf/2609.14858), NeurIPS 2026). [Repo](https://github.com/google-research/dream-rsi): Apache-2.0, 2 commits, "not intended for production".

**What it improves.** Only an *exploration policy*: Python code that decides how a fixed coding agent spends its attempts on a task. It doesn't touch skills or prompts.

**What it learns from.** An automatic numeric scorer, such as a benchmark score or kernel speed.

**The loop:**
1. Run the current policy and save the attempt tree as a "replay world".
2. An agent rewrites the policy code.
3. Every candidate is **replayed on all saved worlds**.
4. The best is promoted, and **the current version can win**, so a candidate that's worse on replay is never kept.

There's no human gate.

**For chub.** It doesn't fit interactive, human-driven sessions. The idea worth taking is **replaying recorded runs to judge a candidate change, with ties keeping the current version.**

## Skills across the three agents (late 2026)

All three read the same **SKILL.md** format (frontmatter `name` and `description`, plus support files). Each loads a skill's full text only when a request matches its description.

| | Where skills live | Turn off automatic use | Detecting use |
|---|---|---|---|
| Claude Code | `.claude/skills`, `~/.claude/skills`, plugins/marketplaces | `disable-model-invocation: true` | `Skill` tool call; PreToolUse/PostToolUse hook on `Skill`; `/name` shows as command tags in the transcript |
| Codex | `.agents/skills` (each folder up to the repo root), `~/.agents/skills`, `/etc/codex/skills`, plugins | `agents/openai.yaml` `policy.allow_implicit_invocation: false`; `[[skills.config]] enabled=false` | `$skill` in the session logs; **not verified**: reads of the SKILL.md path |
| OpenCode | `.opencode/skills`, **and it also reads `.claude/skills` and `.agents/skills`**; `opencode.json` extra dirs or HTTP catalogs | `metadata.opencode/autoinvoke: false` or `disable-model-invocation: true` | `skill` tool call in a plugin's tool hook (hook name **not verified**) |

**Distributing to all three.** One source per skill, written to `.claude/skills/` and `.agents/skills/`, which together cover all three. Generate `agents/openai.yaml` and the Claude frontmatter from the same metadata.

**Detecting use everywhere.** A reliable fallback is any read of a known SKILL.md path.

## What chub should take

- **From Hermes:**
  - the ledger (before/after by hash)
  - usage counts kept outside SKILL.md, with the active → stale → archived lifecycle
  - who created each skill (agent or person)
  - archive instead of delete
  - the skills guard scan
  - the review prompt's order: patch the loaded skill first, prefer broad skills, never name a skill after a single session
- **From self-evolution:** the shape of the pipeline (eval set from sessions → mutate → checks → PR) and the session importers. Check the licence first.
- **From DREAM-RSI:** a replay set built from past Sessions, where ties keep the current version.

## Risks to design against

- **Drift and bloat.** Hermes's "be active" bias. Counter with size and growth caps, a purpose check, merging rather than adding, and expiry.
- **Reward hacking.** An LLM judge or a "fewer corrections" metric can be gamed. Counter with held-out evals, real signals (CI, reverts) and a human gate.
- **Prompt injection through recorded Sessions.** A poisoned README could become a team skill. Counter by:
  - treating mined text as data
  - scanning proposals for shell commands, secrets and config writes
  - never auto-promoting `scripts/`
  - having a human review every executable change
  - redacting secrets before mining
- **One person's quirk becoming everyone's rule.** Keep personal preferences separate from team skills, and require evidence from a minimum number of distinct people or Sessions before proposing a change.
