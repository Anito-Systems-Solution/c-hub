import { ChubError, type Logger } from "@chub/core";
import { z } from "zod";
import { type WebhookDelivery, type WebhookHandler } from "../../shared/github-webhook.route.js";
import { installationCreated, installationStatusChanged, type SyncDependencies } from "../domain/installation-sync.js";
import { type Project } from "../domain/project.js";
import { type Installation, statusAfter, type Workspace, type WorkspaceStatus } from "../domain/workspace.js";

const installationPayload = z.object({
  installation: z.object({
    id: z.number().int(),
    account: z.object({ id: z.number().int(), login: z.string().min(1), type: z.string().min(1) }),
  }),
});

/** Reads a webhook payload with `schema`; a payload GitHub wouldn't send answers CHUB_E_VALIDATION. */
export function payloadOf<T>(schema: z.ZodType<T>, delivery: WebhookDelivery): T {
  const parsed = schema.safeParse(delivery.payload);
  if (parsed.success) return parsed.data;
  const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
  throw new ChubError("CHUB_E_VALIDATION", {
    message: `The ${delivery.event} webhook's payload is missing or has bad fields: ${fields.join(", ")}.`,
  });
}

function installationOf(delivery: WebhookDelivery): Installation {
  const { installation } = payloadOf(installationPayload, delivery);
  return {
    githubAccountId: installation.account.id,
    githubLogin: installation.account.login,
    accountType: installation.account.type,
    installationId: installation.id,
  };
}

/** One `project.added` or `project.removed` line per Project. */
export function logProjects(logger: Logger, event: string, projects: readonly Project[]): void {
  for (const project of projects)
    logger.info(event, {
      workspace_id: project.workspaceId,
      project_id: project.id,
      remote: project.remote,
    });
}

/**
 * `installation` deliveries: `created` makes the Workspace and its Projects; `deleted`, `suspend` and `unsuspend`
 * set its status. Other actions (`new_permissions_accepted`) are ignored.
 */
export function installationWebhook(deps: SyncDependencies, logger: Logger): WebhookHandler {
  return async (delivery) => {
    const log = logger.child({ correlation_id: delivery.correlationId });
    const statusChanged = (workspace: Workspace, from: WorkspaceStatus | undefined) => {
      log.info("workspace.status_changed", { workspace_id: workspace.id, from, to: workspace.status });
    };
    if (delivery.action === "created") {
      const { workspace, created, previousStatus, added } = await installationCreated(deps, installationOf(delivery));
      if (created)
        log.info("workspace.created", {
          workspace_id: workspace.id,
          github_login: workspace.githubLogin,
          installation_id: workspace.installationId,
        });
      else if (previousStatus !== workspace.status) statusChanged(workspace, previousStatus);
      logProjects(log, "project.added", added);
      return "processed";
    }
    const status = delivery.action === undefined ? undefined : statusAfter(delivery.action);
    if (status === undefined) return "ignored";
    const change = await installationStatusChanged(deps.store, installationOf(delivery).installationId, status);
    if (change !== undefined) statusChanged(change.workspace, change.previousStatus);
    return "processed";
  };
}
