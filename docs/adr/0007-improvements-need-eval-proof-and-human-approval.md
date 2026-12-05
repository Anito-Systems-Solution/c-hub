# Every improvement must beat its eval baseline, and a human approves it

chub's learning loop can propose changes to **Skills** and other agent-facing artifacts, but a change is kept only if it scores higher than the current version's recorded baseline on its eval suite, and a person then approves it. Ties keep the current version. Proposals carry their proof: the diff, the before and after scores, and the Sessions that motivated them. One bad automatic edit to a shared Skill silently degrades every Agent on a team, and recorded Sessions can carry prompt-injected text, so neither an unproven nor an unreviewed change is ever adopted.

## Considered Options

- **Hermes Agent's live loop:** patch skills straight to disk after every N turns, no evals. Rejected for the reasons above.
- **ai-memory's auto-improve default:** auto-approve validated proposals. Rejected; we keep its validation and rejection memory, but require approval.
