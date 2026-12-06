import { type Logger } from "@chub/core";
import { z } from "zod";
import { type WebhookHandler } from "../../shared/github-webhook.route.js";
import { canonicalRemote } from "../domain/canonical-remote.js";
import { reposAdded, reposRemoved } from "../domain/installation-sync.js";
import { type GithubRepo } from "../domain/project.js";
import { type WorkspaceStore } from "../domain/workspace-store.port.js";
import { logProjects, payloadOf } from "./installation.webhook.js";

const repo = z.object({ id: z.number().int(), full_name: z.string().min(1), private: z.boolean().default(false) });

const repositoriesPayload = z.object({
  installation: z.object({ id: z.number().int() }),
  repositories_added: z.array(repo).default([]),
  repositories_removed: z.array(repo.partial({ full_name: true, private: true })).default([]),
});

/** These payloads don't carry a repo's default branch; the Project keeps the one it has, if any. */
const toGithubRepo = (added: z.infer<typeof repo>): GithubRepo => ({
  githubRepoId: added.id,
  remote: canonicalRemote(added.full_name),
  defaultBranch: null,
  isPrivate: added.private,
});

/** `installation_repositories` deliveries: `added` makes Projects active, `removed` marks them `removed`. */
export function installationRepositoriesWebhook(store: WorkspaceStore, logger: Logger): WebhookHandler {
  return async (delivery) => {
    const { correlationId, action } = delivery;
    if (action !== "added" && action !== "removed") return "ignored";
    const payload = payloadOf(repositoriesPayload, delivery);
    const installationId = payload.installation.id;
    const log = logger.child({ correlation_id: correlationId });
    if (action === "added") {
      const { changed } = await reposAdded(store, installationId, payload.repositories_added.map(toGithubRepo));
      logProjects(log, "project.added", changed);
    } else {
      const ids = payload.repositories_removed.map((removed) => removed.id);
      const { changed } = await reposRemoved(store, installationId, ids);
      logProjects(log, "project.removed", changed);
    }
    return "processed";
  };
}
