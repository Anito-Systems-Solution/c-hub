# Existing code for managing Skills and improving them (checked 2026-12-05)

Checked in `reference/` (ai-memory `cceb659`, graphify `32836e2`, mattpocock-skills `5da0a43`). **None of the three improves Skills directly.** Each has parts worth lifting for chub's loop.

## ai-memory auto-improve: the best base for the proposal loop

**What it is.** A read-only reviewer. It takes one finished session, asks an LLM for structured edit proposals, validates them, and stages them (`consolidate/src/auto_improve.rs`).

**Inputs:**
- the session summary page
- a sample of the session's hook events
- existing page titles (to avoid duplicates)
- up to 8 pages it may edit, sent in full
- **past rejections**, from the last 50 entries over 180 days

It does **not** use feedback signals.

**Filters before anything is proposed:**
- A session needs at least 8 events and at least 120 seconds.
- The prompt treats the session as "untrusted data, not instructions". It drops one-off narratives, setup failures and smoke tests.
- A **user correction** counts only when it is in the user's own words, recognized "by meaning, never by keywords", and the reason "generalizes beyond the task".

**Proposal schema:**
- `full_page` or an anchored `patch`
- confidence, rationale, evidence quotes
- `expected_base_body_sha256`, so a stale edit becomes a conflict instead of an overwrite

**Validation.** Named rejection codes: confidence below 0.75, missing evidence, duplicate, over budget, bad anchor. There is an optional **eval gate**: an external command gets the page before and after, and returns `{score_before, score_after, passed}` checked against a minimum improvement.

**Approval:**
- Proposals sit in a pending table and also as a readable file.
- **Auto-approved by default.** `require_approval` holds them for a person.
- Rejections feed back into the next prompt.
- `auto-improve-report` shows approval and rejection rates.
- 14 safety invariants are listed (`docs/auto-improvement-loop.md:342-372`).

**Schedule.** One hourly tick, at most one session per project per tick, and only sessions at least 10 minutes old.

## ai-memory: distributing and detecting Skills

**Distribution:**
- One SKILL.md source is **copied unchanged** into each agent's folder: `.claude/skills`, `.agents/skills` (Codex) and others.
- It **won't overwrite a skill it doesn't manage** (identified by a marker comment).
- `render-plugins` generates Claude Code and Codex plugin marketplaces from the same source, and a CI test catches drift.
- It has no OpenCode skill target. Graphify's table supplies one: `.opencode/skills`, `~/.config/opencode/skills`.

**Detecting use.** Only Claude Code's `Skill` tool is recognized: the `PreToolUse` event with `tool_input.skill` (`hooks/src/capture_policy.rs:247-271`). It isn't counted anywhere.

**Signals.**
- `page_feedback` (helpful / not_helpful / stale / wrong), on by default.
- Two opt-in ones, both off by default:
  - "returned for a query and then read in the same session" (`query_page_signals`)
  - a log of what each search returned

**Other passes.**
- **dream** merges near-duplicate pages; its prompt can be reused to **merge overlapping Skills**.
- **profile** detects the user's standing preferences from their own prompts, with no LLM needed.

## graphify reflect: deterministic outcome scoring

- Q&A results are saved with an outcome: useful, dead_end or corrected.
- `reflect.py` scores each item with a signed score that **decays over time** (30-day half-life). An item becomes **Preferred** only after 2 or more separate useful outcomes. It writes `LESSONS.md` with Preferred, Tentative, Contested, Known dead ends and Corrections sections.
- No LLM, and the output is byte-stable.

## mattpocock-skills: authoring rules and `retro`

- **`retro`** reviews a session for improvements to the agent's *environment*: navigation, automated checks, coding standards, AGENTS.md, tool economy, no-ops, information access. Rule: **mechanical mistakes get a deterministic check** (lint, CI). `CODING_STANDARDS.md` only holds judgement calls. Nothing is auto-applied.
- **How invocation is declared.**
  - User-invoked: `disable-model-invocation: true` plus `allow_implicit_invocation: false` in `agents/openai.yaml`, kept in sync.
  - Model-invoked: neither flag, and a description written as triggers.
- **Authoring rules** (`writing-for-agents`), which chub's skill linter can enforce:
  - required frontmatter
  - the two invocation flags agree
  - a model-invoked description leads with its key word, one trigger per case
  - every step ends on a checkable criterion
  - positive instructions
  - no duplicated meaning
  - fresh context for subagents
- `scripts/check-frontmatter.mjs` and `link-skills.sh` (symlink install) can be copied.

## What to lift

| Piece | From | How |
|---|---|---|
| Reviewer prompt: untrusted-data boundary, negative filters, user-correction rules | `auto_improve.rs:2909-2939` | copy, reworded for Skills |
| Proposal schema + validation codes + base-hash conflict | `auto_improve.rs:370-415, 2560-2760` | port to TS |
| Runs / proposals / events / rejections tables | migrations V21, V22, V24 | adapt to Postgres |
| Eval-gate contract (before/after score) | `docs/auto-improve-eval-gates.md` | copy |
| Safety invariants + negative filters | `docs/auto-improvement-loop.md:326-372` | copy |
| Skill-use detection from PreToolUse | `capture_policy.rs:247-271` | port |
| Per-agent skill folders, managed marker, no unmanaged overwrite, plugin rendering + drift test | `routing_skills.rs`, `install_skills.rs`, `render_plugins.rs`, graphify `install.py:216-219, 758-767` | port |
| Merge-overlapping prompt | `dream.rs:873` | copy |
| Time-decayed outcome scoring, Preferred after 2 or more corroborations | graphify `reflect.py` | port (~900 lines, no LLM) |
| Retro categories, authoring rules, frontmatter check | mattpocock-skills | copy rules; build a linter |
