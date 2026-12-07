import { ChubError } from "@chub/core";
import { canonicalRemote } from "./canonical-remote.js";
import { type Project } from "./project.js";
import { type ProjectAccess, type Requester } from "./repo-access.js";
import { type Workspace } from "./workspace.js";
import { type WorkspaceStore, type WorkspaceWithProjects } from "./workspace-store.port.js";

/** What the reads need: the store and the access check every read goes through. */
export interface ReadDependencies {
  store: WorkspaceStore;
  access: ProjectAccess;
}

/** The Workspaces and Projects this Person can read on GitHub; a Workspace with none of them isn't listed. */
export async function readableWorkspaces(
  deps: { store: Pick<WorkspaceStore, "listActive">; access: ProjectAccess },
  person: Requester,
): Promise<WorkspaceWithProjects[]> {
  const readable: WorkspaceWithProjects[] = [];
  for (const { workspace, projects } of await deps.store.listActive()) {
    const visible: Project[] = [];
    for (const project of projects) if (await deps.access.canRead(person, project)) visible.push(project);
    if (visible.length > 0) readable.push({ workspace, projects: visible });
  }
  return readable;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Project if it exists and this Person can read it; CHUB_E_NOT_FOUND otherwise, so a missing and a hidden one look alike. */
export async function readableProject(
  deps: { store: Pick<WorkspaceStore, "findProject">; access: ProjectAccess },
  person: Requester,
  id: string,
): Promise<Project> {
  const project = uuid.test(id) ? await deps.store.findProject(id) : undefined;
  if (project === undefined || !(await deps.access.canRead(person, project))) throw new ChubError("CHUB_E_NOT_FOUND");
  return project;
}

/**
 * The Workspace and Project a git remote (any form canonical-remote.ts reads) names, if this Person can read it;
 * CHUB_E_PROJECT_NOT_FOUND otherwise, so an unknown and a hidden repo look alike.
 */
export async function resolvedProject(
  deps: { store: Pick<WorkspaceStore, "listActive">; access: ProjectAccess },
  person: Requester,
  remote: string,
): Promise<{ workspace: Workspace; project: Project }> {
  const wanted = canonicalRemote(remote);
  for (const { workspace, projects } of await deps.store.listActive()) {
    const project = projects.find((candidate) => candidate.remote === wanted);
    if (project !== undefined && (await deps.access.canRead(person, project))) return { workspace, project };
  }
  throw new ChubError("CHUB_E_PROJECT_NOT_FOUND", {
    hint: `Install the chub GitHub App on ${wanted.replace(/^github\.com\//, "")}'s account or org and give it this repo, then try again.`,
  });
}
