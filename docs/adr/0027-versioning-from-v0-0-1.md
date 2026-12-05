# Versioning starts at v0.0.1 and stays pre-1.0 until M11

chub's first release is **v0.0.1**. Releases follow semver with small, proper increments, cut by release-please from Conventional Commits.

release-please runs in pre-1.0 mode. `release-please-config.json` sets:

```json
{
  "packages": {
    ".": {
      "release-type": "node",
      "initial-version": "0.0.1",
      "bump-minor-pre-major": true,
      "bump-patch-for-minor-pre-major": true
    }
  }
}
```

While the version is below 1.0.0:
- `fix:` and `feat:` commits bump the patch number (0.0.1 → 0.0.2).
- Breaking changes bump the minor number (0.0.x → 0.1.0).

**A milestone's release** is the next v0.0.x release that release-please cuts when the milestone's PR merges. No Spec, Ticket or doc pins a version number beyond v0.0.1.

**v1.0.0 is cut at the end of M11** ("Dogfood and v1"), once its 1.0 criteria are met, using a `Release-As: 1.0.0` commit footer. After 1.0, normal semver applies: `feat:` bumps the minor number and `fix:` the patch. This amends ADR 0018: before 1.0, approved evolution milestones ship as patch releases, not minor ones.

## Considered Options

- **One minor version per milestone (0.1.0 … 0.11.0):** rejected. It hard-codes the milestone count into version numbers, and release-please wouldn't produce those numbers from Conventional Commits anyway.
- **Start at 1.0.0:** rejected. chub isn't stable until it has run its own development end to end.
