# A stable control chub instance serves chub's own repo

chub is built with chub (ADR 0019), so chub's own repo needs a chub server that stays up. Staging can't be it: every milestone gate redeploys staging and may roll it back, which would wipe out live Claims and Sessions.

So there is a separate **control chub instance**:
- It runs on Dokploy as its own application, separate from staging, with its own domain, its own Postgres and its own backups.
- It has its **own GitHub App**, installed on c-hub. The staging App stays installed only on the sandbox repos.
- It is upgraded **only after staging passes** the release gate (`verification.md` §7) for that release. It never runs a release that staging hasn't proven.
- If an upgrade fails its health checks, it is redeployed on the **previous release**, and the autopilot carries on against that release.
- If the control instance is down, the autopilot waits for it to come back and posts one `ready-for-human` notice. GitHub stays the work list (ADR 0003), so no Ticket is lost. (Before the M11 cut-over, M11-02c #152, it falls back to the Project Scripts instead; #152 deletes them.)

**The control instance arrives in M11-01 (#157). Until then, chub's repo stays on the Project Scripts** (`scripts/next-ticket.sh`, `claim-ticket.sh`, `close-ticket.sh`). No Ticket may assume that `chub next` or `chub claim` works on c-hub before then.

## Considered Options

- **Use staging for chub's own work:** rejected. Staging is redeployed and rolled back by every gate.
- **Stay on the scripts until v1:** rejected. chub would ship features its own team never used day to day.
- **Production as the control instance:** rejected for now. There is no production deployment before M11, and chub's repo needs the control instance from M11-01 (#157), before production is ready.

## Consequences

- The bootstrap (M0-00) adds the control instance's Dokploy application, domain and GitHub App credentials.
- The release workflow gains an "upgrade control" step that runs only after the staging gate is green, and a rollback step to the previous image.
