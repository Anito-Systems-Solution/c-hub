# Requirements register

The owner's numbered requirements for chub. Each entry says what is required and points to the ADR, Spec or Ticket that delivers it. Audits check the plan's coverage against this list (ADR 0029). Numbers are stable: a requirement is never renumbered, and a dropped one is marked dropped rather than deleted.

The original list lived only in an audit brief and was never committed. This register was rebuilt on 2026-12-05 (#153). It keeps every number the audit reports cite (5, 10, 15, 16, 17 and 19); the other numbers were assigned when the register was rebuilt. Requirements 20–25 are the owner's decisions in #153.

Spec numbers: M0 #1, M1 #2, M2 #3, M3 #4, M4 #5, M5 #6, M6 #7, M7 #8, M8 #9, M9 #113, M10 #133, and M11 #156.

"Map components" lists the components in `docs/agents/map.json` whose `requirements` include the number. It must match the map exactly, and every Ticket cited under "Delivered by" belongs to one of those components.

| # | Requirement | Delivered by | Map components |
|---|---|---|---|
| 1 | **See what Agents did.** Every Agent Session (Claude Code, Codex, OpenCode), with its Prompts, tool calls and Changes, is recorded and visible to the team. | ADR 0002; M1 #2 | `event-protocol`, `capture`, `sessions` |
| 2 | **One self-hosted team server**, with thin capture clients that queue offline and redact before upload. The same stack runs on one laptop. | ADR 0002, ADR 0006, ADR 0012; M0 #1 | `server-foundation`, `postgres`, `capture`, `redaction` |
| 3 | **GitHub Issues are the work list**, with atomic Claims held by chub, so two Agents never take the same Ticket. | ADR 0003; M2 #3 | `github-sync`, `claims`, `briefing` |
| 4 | **See how the code connects:** a code graph, `trace` and Provenance from a file back to its Sessions and Prompts. | ADR 0004; M1-09 #41 (Provenance), M3 #4 (code graph retention: M3-08 #169) | `mcp`, `graph-extract`, `code-analysis`, `graph-query` |
| 5 | **Docs governed in each repo, with an accurate generated CHANGELOG** from Conventional Commit PR titles. | ADR 0005; M0-03 #13, M5 #6; the Playbook's Conventional Commit and release-please gate (ADR 0019, M10 #133) | `repo-machinery`, `docs-index`, `playbook` |
| 6 | **See what's unhealthy:** the Blueprint and Health checks with ready-to-paste fixes. | M4 #5 | `blueprint`, `blueprint-viewer`, `health` |
| 7 | **Lift code, don't fork:** copy only the upstream code each capability needs, with provenance and licence kept. | ADR 0001, `LIFTED.md`; M0-04 #14 | `repo-machinery` |
| 8 | **Skills and Agent Definitions are managed centrally** and synced to every machine and Agent. | ADR 0020 (written by M7-01 #89); M7 #8 (chub's own vendored Skills: M7-07 #170) | `skills` |
| 9 | **The learning loop improves Skills and Project Scripts only with eval proof.** | ADR 0007; M8 #9 | `learning-loop`, `eval-runner` |
| 10 | **Agents use Secrets without seeing them.** Met against accidental leaks; the remaining risk from a determined Agent is stated in ADR 0008. | ADR 0008; M6 #7 (#81, #85, #86, #88, M6-01c #166, M6-05c #167) | `identity`, `redaction`, `vault`, `secret-runner` |
| 11 | **Coding standards are enforced by CI** wherever a machine can check them, and by `/code-review` otherwise. | ADR 0009, `CODING_STANDARDS.md`; M0-02 #12; the Playbook's PR check, M4-08b #165 | `repo-machinery`, `health` |
| 12 | **Every file has one correct place,** and the layout is gated in CI. | ADR 0010; M0-01 #11; the Playbook's layout rule, M4-08b #165 | `repo-machinery`, `health` |
| 13 | **"Done" means proven on the real running system,** with structured logs that explain failures. | ADR 0011, `docs/agents/verification.md`; M0-12 #15, M0-13 #18, M0-14 #19 | `repo-machinery`, `core` |
| 14 | **One workflow for people and Agents:** grill-with-docs → to-spec + to-tickets → implement (`tdd`) → code-review → retro, with GitHub as the only status record. | ADR 0013, `docs/agents/working-on-tickets.md`; M0-19a #111 | `stopgap-autopilot`, `autopilot` |
| 15 | **Development runs unattended.** A person is needed only for the one-time bootstrap and for choosing Opportunities; hand-offs notify the owner but never stop the line. | ADR 0013, ADR 0007 (automated approver), ADR 0018; M0-00 #10, M0-15a #28, M0-15b #29, M0-16a #30, M0-16b #31, M10-07a #141, M10-07b #142, M10-08 #143, M10-13 #149 | `repo-machinery`, `stopgap-autopilot`, `autopilot` |
| 16 | **The product keeps improving itself:** regressions (failing scenarios, new error codes, worse Scorecards) are fixed automatically, and improvements become Opportunities. | ADR 0018; M9 #113; the Scorecard step stays in the product staging gate (M10-10b #146) | `signals`, `evolution-loop`, `autopilot` |
| 17 | **Product completeness:** the Playbook ships everything chub's own repo uses, including evolve, `chub signals collect`, the log shipper, the `chub.evolution.json` template, the Conventional Commit and release-please gate, a Skills bootstrap and the audit part. | ADR 0019; M10 #133 (M10-15a #171, M10-15b #172, M10-16 #173) | `playbook` |
| 18 | **chub is built with chub:** chub's own repo switches from its stop-gaps to the product and deletes them. | ADR 0019, ADR 0026; M11-02a #150, M11-02b #151, M11-02c #152; M11 Spec #156 | `dogfood` |
| 19 | **Automated audits,** run after every milestone and every new Spec: deterministic checks, then fresh sliced sessions within the context cap, filed as bugs, Tickets or Opportunities. Every Agent job starts with a fresh context. | ADR 0029, ADR 0028; M10-16 #173 (audit Playbook part and `chub audit`), plus the stop-gap audit workflow for chub's repo, M0-22 #168 | `stopgap-autopilot`, `playbook` |
| 20 | **Personal accounts are first-class.** chub never requires an org; label fallbacks stay and are tested on both owner types. | ADR 0023, ADR 0014 (written by M2-01a #44); M0-00 #10 (org and personal sandboxes) | `repo-machinery`, `workspaces`, `github-sync` |
| 21 | **Free GitHub Actions limits.** chub's repo stays public, and its CI uses only standard GitHub-hosted runners within the concurrent-job and storage limits. Agents read only members' issues and comments. | ADR 0024; M0-20 #154 | `repo-machinery` |
| 22 | **Apache-2.0,** with a `NOTICE` carrying the upstream notices, shipped in the image and the npm package. | ADR 0025; M0-20 #154 (licence files), M11-04 #159 (licence notices) | `repo-machinery`, `dogfood` |
| 23 | **A stable control instance** serves chub's own repo, separate from staging, upgraded only after staging passes. | ADR 0026; M0-00 #10, M11-01 #157 | `repo-machinery`, `deploy` |
| 24 | **Versioning starts at v0.0.1** with small pre-1.0 increments; v1.0.0 is cut at the end of M11. | ADR 0027; M0-03 #13, M10-15b #172, M11-09 #164 | `repo-machinery`, `playbook`, `dogfood` |
| 25 | **A hard cap of about 150k tokens per Agent session,** with each Ticket's ~90k as its planning estimate. | ADR 0028; the `context_overrun` Signal (ADR 0029); M0-22 #168, M10-16 #173 | `stopgap-autopilot`, `signals`, `playbook` |
