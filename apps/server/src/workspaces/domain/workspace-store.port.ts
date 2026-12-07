import { type GithubRepo, type Project } from "./project.js";
import { type Installation, type Workspace, type WorkspaceStatus } from "./workspace.js";

/** What an installation's sync changed, so the boundary logs only real changes. */
export interface InstallResult {
  workspace: Workspace;
  created: boolean;
  /** The status before, when the Workspace already existed. */
  previousStatus: WorkspaceStatus | undefined;
  /** Projects that are new, or were `removed` and are active again. */
  added: Project[];
}

export interface StatusChange {
  workspace: Workspace;
  previousStatus: WorkspaceStatus;
}

/** A Workspace with its active Projects, for reads. */
export interface WorkspaceWithProjects {
  workspace: Workspace;
  projects: Project[];
}

export interface WorkspaceStore {
  /**
   * In one transaction: adds the Workspace (or makes it active again with this installation) and adds or reactivates
   * a Project per repo. Replaying the same installation changes nothing.
   */
  install(installation: Installation, repos: readonly GithubRepo[]): Promise<InstallResult>;
  /** The Workspace of this installation, if chub knows it. */
  findByInstallation(installationId: number): Promise<Workspace | undefined>;
  /** Adds or reactivates these repos' Projects; returns those that changed. */
  addProjects(workspace: Workspace, repos: readonly GithubRepo[]): Promise<Project[]>;
  /** Marks these repos' Projects `removed`, keeping them; returns those that changed. */
  removeProjects(workspace: Workspace, githubRepoIds: readonly number[]): Promise<Project[]>;
  /** Sets the status; returns the change, or undefined when it already had it. */
  setStatus(workspace: Workspace, status: WorkspaceStatus): Promise<StatusChange | undefined>;
  /** The Workspace with this id, if any. */
  findById(id: string): Promise<Workspace | undefined>;
  /** The Project with this id, if any, whatever its status. */
  findProject(id: string): Promise<Project | undefined>;
  /** Every active Workspace with its active Projects, oldest first. Callers filter by repo access. */
  listActive(): Promise<WorkspaceWithProjects[]>;
}
