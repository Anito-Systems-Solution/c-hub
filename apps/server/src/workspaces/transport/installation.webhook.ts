import { ChubError, type Logger } from "@chub/core";
import { z } from "zod";
import { type WebhookDelivery, type WebhookHandler } from "../../shared/github-webhook.route.js";
import { installationCreated, installationStatusChanged, type SyncDependencies } from "../domain/installation-sync.js";
import { type Project } from "../domain/project.js";
import { type Installation, statusAfter } from "../domain/workspace.js";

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
    const { correlationId } = delivery;
    if (delivery.action === "created") {
      const { workspace, created, previousStatus, added } = await installationCreated(deps, installationOf(delivery));
      const fields = { correlation_id: correlationId, workspace_id: workspace.id, github_login: workspace.githubLogin };
      if (created) logger.info("workspace.created", { ...fields, installation_id: workspace.installationId });
      else if (previousStatus !== workspace.status)
        logger.info("workspace.status_changed", { ...fields, from: previousStatus, to: workspace.status });
      logProjects(logger.child({ correlation_id: correlationId }), "project.added", added);
      return "processed";
    }
    const status = delivery.action === undefined ? undefined : statusAfter(delivery.action);
    if (status === undefined) return "ignored";
    const change = await installationStatusChanged(deps.store, installationOf(delivery).installationId, status);
    if (change !== undefined)
      logger.info("workspace.status_changed", {
        correlation_id: correlationId,
        workspace_id: change.workspace.id,
        from: change.previousStatus,
        to: change.workspace.status,
      });
    return "processed";
  };
}
