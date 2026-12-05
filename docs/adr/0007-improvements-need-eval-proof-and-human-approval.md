# Every improvement must beat its eval baseline, and then be approved (by a person, unless the Workspace picks the automated approver)

chub's learning loop can propose changes to **Skills** and other agent-facing artifacts, but a change is kept only if it scores higher than the current version's recorded baseline on its eval suite, and a person then approves it (see the 2026-12-05 amendment for the automated approver). Ties keep the current version. Proposals carry their proof: the diff, the before and after scores, and the Sessions that motivated them. One bad automatic edit to a shared Skill silently degrades every Agent on a team, and recorded Sessions can carry prompt-injected text, so neither an unproven nor an unreviewed change is ever adopted.

## Considered Options

- **Hermes Agent's live loop:** patch skills straight to disk after every N turns, no evals. Rejected for the reasons above.
- **ai-memory's auto-improve default:** auto-approve validated proposals. Rejected; we keep its validation and rejection memory, but require approval.

## Amended 2026-12-05 (#153)

A solo owner, or a team whose work is done by the autopilot, could never adopt anything under the rules above: Evidence needs 2 distinct people, and approval needs a person who may not be there (ADR 0013). The rule is now:

- **The proof is never optional.** A Proposal is adopted only if it passes the **Proof Gate**: it beats the Baseline on held-out cases by the margin, regresses no case and passes the guard scan. Ties keep the current version. No setting turns this off.
- **Who approves is a Workspace setting** (ADR 0019, M10-13 #149). The default is a person in Learning Review. The other choice is the **automated approver**, which approves a Proposal that passed the Proof Gate, auto-merges its PR on green checks, and approves mined Eval Cases itself. Proposals that change executable code (Project Scripts) are one-way doors and also need the extra automated gates in ADR 0013.
- **Solo or automated Evidence is a Workspace setting.** By default, an Opportunity needs Evidence from at least 2 Sessions and 2 distinct people. With the setting on, Evidence from one person or from automated actors (the autopilot, audit and retro jobs) counts once it appears across **2 or more Tickets or runs**. Personal Notes still work as before for teams that leave it off.
- **chub's own Workspace** turns both on: it uses the automated approver and counts solo or automated Evidence, so chub's learning loop runs with nobody present (requirement 15 in `docs/requirements.md`). Its Workspace Skills Repo has `chub-eval.yml` installed.
- **Where this ADR and the M8 Spec (#9) disagree, this ADR wins.** The M8 Spec's "2 Sessions and 2 distinct people" and "a person approves" are the defaults, not fixed rules. Tickets that build M8 must leave room for both settings, and M10-13 adds them.
