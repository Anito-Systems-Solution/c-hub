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
