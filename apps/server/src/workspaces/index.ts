// The workspaces feature (M0-08a): installing chub's GitHub App creates the team's Workspace, and every repo the
// installation can see becomes a Project. GitHub's installation webhooks keep both in step.
import { type Logger } from "@chub/core";
import { type WebhookHandler } from "../shared/github-webhook.route.js";
import { type SyncDependencies } from "./domain/installation-sync.js";
import { installationRepositoriesWebhook } from "./transport/installation-repositories.webhook.js";
import { installationWebhook } from "./transport/installation.webhook.js";

export { GithubInstallationRepos } from "./infra/installation-repos.github.js";
export { PgWorkspaceStore } from "./infra/workspace-store.pg.js";

/** The feature's webhook handlers, by GitHub event name. */
export function workspaceWebhookHandlers(deps: SyncDependencies, logger: Logger): Record<string, WebhookHandler> {
  return {
    installation: installationWebhook(deps, logger),
    installation_repositories: installationRepositoriesWebhook(deps.store, logger),
  };
}
