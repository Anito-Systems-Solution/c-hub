# Dokploy recordings

Output of `scripts/deploy-staging.sh record-state` (M0-11): `project.all`, `compose.one` and `schedule.list`, env values
redacted to `***` except `CHUB_VERSION`, project and Compose ids replaced with stable placeholders.

- `empty-project.json`: a project with no Compose app.
- `staging-0.0.1.json`: `c-hub-staging` deployed at 0.0.1, with its domain and both schedules. Its `composeFile` is the
  string `@repo`: the test swaps in the repo's `compose.dokploy.yaml`, so editing that file doesn't stale the recording.
- `refused.json`: `project.all` answering 401.

Re-record from the owner's Dokploy with `DOKPLOY_URL=… DOKPLOY_API_TOKEN=… DOKPLOY_PROJECT_ID=… scripts/deploy-staging.sh record-state`
and check the response shapes against these files. The first three were written from the Dokploy API reference, not
recorded: the owner's Dokploy wasn't reachable from the build. Replace them with real recordings on the first live run.
