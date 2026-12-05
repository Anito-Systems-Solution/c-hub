# chub's repo moved to an org, but chub never requires one

chub's own repo moved from the personal account `anthonykewl20` to the GitHub org **Anito-Systems-Solution** (`Anito-Systems-Solution/c-hub`) on 2026-12-05. The scripts read the repo from the git remote, so only the remote, `docs/agents/issue-tracker.md` and any hard-coded references needed changing. GitHub redirects the old `anthonykewl20/c-hub` URLs, but docs and Tickets use the new name.

Moving chub's repo is about chub's own development. **The product never requires an org.** Personal-account users are first-class:
- Every feature works on a repo owned by a personal account, with a personal-account GitHub App installation.
- Where GitHub offers a feature only to orgs (issue types, org-level Projects and fields, team membership), chub uses the label fallbacks from ADR 0014. Those fallbacks stay, and they are tested.
- The acceptance suite runs against both a personal sandbox repo and an org sandbox repo. A feature isn't done until it passes on both.

## Considered Options

- **Require an org, and drop the label fallbacks:** rejected. Many solo developers and small teams work on personal accounts, and chub has to work for them.
- **Keep chub's repo on the personal account:** rejected. An org gives chub's own development team roles, fine-grained bot tokens and a home that doesn't depend on one person's account.

## Consequences

- The bootstrap (M0-00) creates both an org sandbox and a personal sandbox.
- Code that branches on org versus personal account is covered by tests for both paths. Removing a fallback needs a new ADR.
