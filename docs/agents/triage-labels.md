# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

chub also uses these labels, which aren't triage roles:

| Label | Meaning |
|---|---|
| `spec` | a milestone's Spec issue |
| `ticket` | a Ticket, a sub-issue of a Spec |
| `in-progress` | claimed and being worked on (set by `claim-ticket.sh`) |
| `bug` | a defect; picked before Tickets once it's `ready-for-agent` |
| `released-with-fixes` | a Spec whose milestone PR merged but whose staging gate then failed; it stays open until the fixes reach `main` (ADR 0013). Used by the autopilot's staging gate (M0-16b #31) and milestone status (M0-16a #30) |
| `two-way-door` | a PR that is easy to undo; no extra gates. Set by the merge-danger classifier (M0-17a #108) |
| `one-way-door` | a PR that is hard to undo; it needs the gates the classifier lists, such as a security review. Set by the merge-danger classifier (M0-17a #108) |
| `opportunity` | an Opportunity issue, opened by the evolution loop (M9-10 #123) |
| `stale` | an Opportunity closed because 20 higher-ranked ones are open; removed if it reopens (M9-10 #123) |
| `approved` | added by a person with write access to choose an `opportunity` issue; anyone else's is removed (M9-11 #124) |
