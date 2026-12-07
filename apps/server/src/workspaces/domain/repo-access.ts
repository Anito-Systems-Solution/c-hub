import { errorFields, type Logger } from "@chub/core";
import { type AccessCache } from "./access-cache.port.js";
import { type Project } from "./project.js";
import { type AccessLevel, type ProjectPermission } from "./repo-permission.port.js";
import { type WorkspaceStore } from "./workspace-store.port.js";

/** Who is asking: the signed-in Person. */
export interface Requester {
  id: string;
  login: string;
}

export interface ProjectAccessDependencies {
  permissions: ProjectPermission;
  cache: AccessCache;
  workspaces: Pick<WorkspaceStore, "findById">;
  logger: Logger;
  now: () => Date;
}

const cacheTtlMs = 5 * 60 * 1000;

/**
 * Repo access (GLOSSARY.md: Person, Project): the one place that answers "may this Person read or write this Project's
 * repo?". chub shows a Person nothing about a repo they can't read on GitHub, so every Workspace or Project read asks
 * here. GitHub being unavailable denies access by throwing CHUB_E_GITHUB_UNAVAILABLE; it never guesses.
 */
export class ProjectAccess {
  constructor(private readonly deps: ProjectAccessDependencies) {}

  async canRead(person: Requester, project: Project): Promise<boolean> {
    return (await this.levelOf(person, project, { publicIsReadable: true })) !== "none";
  }

  async canWrite(person: Requester, project: Project): Promise<boolean> {
    return (await this.levelOf(person, project, { publicIsReadable: false })) === "write";
  }

  private async levelOf(person: Requester, project: Project, options: { publicIsReadable: boolean }) {
    const workspace = await this.deps.workspaces.findById(project.workspaceId);
    if (workspace?.status !== "active" || project.status !== "active")
      return this.logged(person, project, { result: "none", cached: false });
    if (options.publicIsReadable && !project.isPrivate)
      return this.logged(person, project, { result: "read", cached: false });
    const cached = await this.deps.cache.get(person.id, project.id);
    if (cached !== undefined && this.deps.now().getTime() - cached.checkedAt.getTime() < cacheTtlMs)
      return this.logged(person, project, { result: cached.level, cached: true });
    const level = await this.askGithub(person, project, workspace.installationId);
    await this.deps.cache.put(person.id, project.id, { level, checkedAt: this.deps.now() });
    return this.logged(person, project, { result: level, cached: false });
  }

  private async askGithub(person: Requester, project: Project, installationId: number): Promise<AccessLevel> {
    try {
      return await this.deps.permissions.levelFor(installationId, project.remote, person.login);
    } catch (err) {
      this.deps.logger.warn("access.github_failed", {
        person_id: person.id,
        project_id: project.id,
        error: errorFields(err),
      });
      throw err;
    }
  }

  private logged(person: Requester, project: Project, { result, cached }: { result: AccessLevel; cached: boolean }) {
    this.deps.logger.info("access.checked", { person_id: person.id, project_id: project.id, result, cached });
    return result;
  }
}
