// The workspaces feature (M0-08a): installing chub's GitHub App creates the team's Workspace, and every repo the
// installation can see becomes a Project. GitHub's installation webhooks keep both in step.
import { type Logger } from "@chub/core";
import { type WebhookHandler } from "../shared/github-webhook.route.js";
import { type SyncDependencies } from "./domain/installation-sync.js";
import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../shared/http-server.js";
import { ProjectAccess, type Requester } from "./domain/repo-access.js";
import { type WorkspaceStore } from "./domain/workspace-store.port.js";
import { getProjectRoute } from "./transport/get-project.route.js";
import { installLinkRoute } from "./transport/install-link.route.js";
import { listWorkspacesRoute } from "./transport/list-workspaces.route.js";
import { resolveProjectRoute } from "./transport/resolve-project.route.js";
import { installationRepositoriesWebhook } from "./transport/installation-repositories.webhook.js";
import { installationWebhook } from "./transport/installation.webhook.js";

export { GithubInstallationRepos } from "./infra/installation-repos.github.js";
export { GithubProjectPermission } from "./infra/repo-permission.github.js";
export { PgAccessCache } from "./infra/access-cache.pg.js";
export { ProjectAccess } from "./domain/repo-access.js";
export { PgWorkspaceStore } from "./infra/workspace-store.pg.js";

/** The feature's webhook handlers, by GitHub event name. */
export function workspaceWebhookHandlers(deps: SyncDependencies, logger: Logger): Record<string, WebhookHandler> {
  return {
    installation: installationWebhook(deps, logger),
    installation_repositories: installationRepositoriesWebhook(deps.store, logger),
  };
}

/** What the read routes need: the stores, the access check, the install link, who is asking and the logger. */
export interface WorkspaceReadOptions {
  store: WorkspaceStore;
  access: ProjectAccess;
  personOf: (request: FastifyRequest) => Promise<Requester>;
  appSlug: () => Promise<string>;
  logger: Logger;
}

/** `GET /v1/workspaces`, `GET /v1/projects/resolve`, `GET /v1/projects/:id` and `GET /v1/github-app`. */
export function workspaceRoutes(options: WorkspaceReadOptions): RouteRegistration[] {
  return [
    listWorkspacesRoute(options),
    resolveProjectRoute(options),
    getProjectRoute(options),
    installLinkRoute(options),
  ];
}
