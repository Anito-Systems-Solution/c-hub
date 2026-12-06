import { ChubError } from "@chub/core";
import { type InstallationRepos } from "./installation-repos.port.js";
import { type GithubRepo, type Project } from "./project.js";
import { type InstallResult, type StatusChange, type WorkspaceStore } from "./workspace-store.port.js";
import { type Installation, type Workspace, type WorkspaceStatus } from "./workspace.js";

export interface SyncDependencies {
  store: WorkspaceStore;
  repos: InstallationRepos;
}

/**
 * The App was installed: reads the full repo list from GitHub first (the webhook's own list can be truncated), then
 * writes the Workspace and its Projects in one transaction, so a GitHub failure leaves nothing half-created.
 */
export async function installationCreated(deps: SyncDependencies, installation: Installation): Promise<InstallResult> {
  const repos = await deps.repos.list(installation.installationId);
  return deps.store.install(installation, repos);
}

async function workspaceOf(store: WorkspaceStore, installationId: number): Promise<Workspace> {
  const workspace = await store.findByInstallation(installationId);
  if (workspace !== undefined) return workspace;
  throw new ChubError("CHUB_E_NOT_FOUND", {
    message: `chub has no Workspace for installation ${String(installationId)}.`,
    hint: "Redeliver the installation's `installation.created` webhook from the App's settings, then this one.",
  });
}

export interface ProjectsChange {
  workspace: Workspace;
  changed: Project[];
}

/** Repos were added to the installation: each becomes an active Project. */
export async function reposAdded(
  store: WorkspaceStore,
  installationId: number,
  repos: readonly GithubRepo[],
): Promise<ProjectsChange> {
  const workspace = await workspaceOf(store, installationId);
  return { workspace, changed: await store.addProjects(workspace, repos) };
}

/** Repos were removed from the installation: their Projects are marked `removed`, data kept. */
export async function reposRemoved(
  store: WorkspaceStore,
  installationId: number,
  githubRepoIds: readonly number[],
): Promise<ProjectsChange> {
  const workspace = await workspaceOf(store, installationId);
  return { workspace, changed: await store.removeProjects(workspace, githubRepoIds) };
}

/** The App was uninstalled, suspended or unsuspended: only the status changes, nothing is deleted. */
export async function installationStatusChanged(
  store: WorkspaceStore,
  installationId: number,
  status: WorkspaceStatus,
): Promise<StatusChange | undefined> {
  return store.setStatus(await workspaceOf(store, installationId), status);
}
