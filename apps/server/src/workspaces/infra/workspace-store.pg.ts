import { ChubError } from "@chub/core";
import { type Database, type Executor } from "../../shared/database.pg.js";
import { type GithubRepo, type Project, type ProjectStatus } from "../domain/project.js";
import {
  type InstallResult,
  type StatusChange,
  type WorkspaceStore,
  type WorkspaceWithProjects,
} from "../domain/workspace-store.port.js";
import { type Installation, type Workspace, type WorkspaceStatus } from "../domain/workspace.js";

const workspaceColumns = [
  "id",
  "github_account_id",
  "github_login",
  "account_type",
  "installation_id",
  "status",
] as const;
const projectColumns = [
  "id",
  "workspace_id",
  "github_repo_id",
  "remote",
  "default_branch",
  "is_private",
  "status",
] as const;

interface WorkspaceRow {
  id: string;
  github_account_id: string;
  github_login: string;
  account_type: string;
  installation_id: string;
  status: string;
}

interface ProjectRow {
  id: string;
  workspace_id: string;
  github_repo_id: string;
  remote: string;
  default_branch: string | null;
  is_private: boolean;
  status: string;
}

function toWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.id,
    githubAccountId: Number(row.github_account_id),
    githubLogin: row.github_login,
    accountType: row.account_type,
    installationId: Number(row.installation_id),
    // The column's CHECK constraint allows only WorkspaceStatus values.
    status: row.status as WorkspaceStatus,
  };
}

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    githubRepoId: Number(row.github_repo_id),
    remote: row.remote,
    defaultBranch: row.default_branch,
    isPrivate: row.is_private,
    // The column's CHECK constraint allows only ProjectStatus values.
    status: row.status as ProjectStatus,
  };
}

const isUpToDate = (workspace: Workspace, installation: Installation) =>
  workspace.status === "active" &&
  workspace.githubLogin === installation.githubLogin &&
  workspace.accountType === installation.accountType &&
  workspace.installationId === installation.installationId;

/** Workspaces and their Projects in Postgres; every change that spans rows runs in one transaction with row locks. */
export class PgWorkspaceStore implements WorkspaceStore {
  constructor(private readonly db: Database) {}

  install(installation: Installation, repos: readonly GithubRepo[]): Promise<InstallResult> {
    return this.db.transaction().execute(async (trx) => {
      const { workspace, created, previousStatus } = await this.activate(trx, installation);
      return { workspace, created, previousStatus, added: await this.upsertProjects(trx, workspace, repos) };
    });
  }

  async findByInstallation(installationId: number): Promise<Workspace | undefined> {
    const row = await this.db
      .selectFrom("workspaces")
      .select(workspaceColumns)
      .where("installation_id", "=", String(installationId))
      .executeTakeFirst();
    return row === undefined ? undefined : toWorkspace(row);
  }

  async findById(id: string): Promise<Workspace | undefined> {
    const row = await this.db.selectFrom("workspaces").select(workspaceColumns).where("id", "=", id).executeTakeFirst();
    return row === undefined ? undefined : toWorkspace(row);
  }

  async findProject(id: string): Promise<Project | undefined> {
    const row = await this.db.selectFrom("projects").select(projectColumns).where("id", "=", id).executeTakeFirst();
    return row === undefined ? undefined : toProject(row);
  }

  async listActive(): Promise<WorkspaceWithProjects[]> {
    const workspaces = await this.db
      .selectFrom("workspaces")
      .select(workspaceColumns)
      .where("status", "=", "active")
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    if (workspaces.length === 0) return [];
    const projects = await this.db
      .selectFrom("projects")
      .select(projectColumns)
      .where("status", "=", "active")
      .where(
        "workspace_id",
        "in",
        workspaces.map((row) => row.id),
      )
      .orderBy("remote")
      .execute();
    return workspaces.map((row) => ({
      workspace: toWorkspace(row),
      projects: projects.filter((project) => project.workspace_id === row.id).map(toProject),
    }));
  }

  addProjects(workspace: Workspace, repos: readonly GithubRepo[]): Promise<Project[]> {
    return this.db.transaction().execute((trx) => this.upsertProjects(trx, workspace, repos));
  }

  async removeProjects(workspace: Workspace, githubRepoIds: readonly number[]): Promise<Project[]> {
    if (githubRepoIds.length === 0) return [];
    const rows = await this.db
      .updateTable("projects")
      .set({ status: "removed", updated_at: new Date() })
      .where("workspace_id", "=", workspace.id)
      .where("github_repo_id", "in", githubRepoIds.map(String))
      .where("status", "=", "active")
      .returning(projectColumns)
      .execute();
    return rows.map(toProject);
  }

  setStatus(workspace: Workspace, status: WorkspaceStatus): Promise<StatusChange | undefined> {
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lockWorkspace(trx, "id", workspace.id);
      if (current === undefined || current.status === status) return undefined;
      const row = await trx
        .updateTable("workspaces")
        .set({ status, updated_at: new Date() })
        .where("id", "=", workspace.id)
        .returning(workspaceColumns)
        .executeTakeFirstOrThrow();
      return { workspace: toWorkspace(row), previousStatus: current.status };
    });
  }

  private async lockWorkspace(
    trx: Executor,
    column: "id" | "github_account_id",
    value: string,
  ): Promise<Workspace | undefined> {
    const row = await trx
      .selectFrom("workspaces")
      .select(workspaceColumns)
      .where(column, "=", value)
      .forUpdate()
      .executeTakeFirst();
    return row === undefined ? undefined : toWorkspace(row);
  }

  /** Inserts the Workspace, or brings the existing one up to date with this installation and active again. */
  private async activate(trx: Executor, installation: Installation): Promise<Omit<InstallResult, "added">> {
    const values = {
      github_login: installation.githubLogin,
      account_type: installation.accountType,
      installation_id: installation.installationId,
      status: "active",
    };
    const inserted = await trx
      .insertInto("workspaces")
      .values({ github_account_id: installation.githubAccountId, ...values })
      .onConflict((conflict) => conflict.column("github_account_id").doNothing())
      .returning(workspaceColumns)
      .executeTakeFirst();
    if (inserted !== undefined) return { workspace: toWorkspace(inserted), created: true, previousStatus: undefined };
    const existing = await this.lockWorkspace(trx, "github_account_id", String(installation.githubAccountId));
    if (existing === undefined)
      throw new ChubError("CHUB_E_INTERNAL", { message: "The Workspace vanished inside its own transaction." });
    if (isUpToDate(existing, installation))
      return { workspace: existing, created: false, previousStatus: existing.status };
    const row = await trx
      .updateTable("workspaces")
      .set({ ...values, updated_at: new Date() })
      .where("id", "=", existing.id)
      .returning(workspaceColumns)
      .executeTakeFirstOrThrow();
    return { workspace: toWorkspace(row), created: false, previousStatus: existing.status };
  }

  /** Adds each repo's Project, or reactivates and refreshes it; returns the Projects that are newly active. */
  private async upsertProjects(trx: Executor, workspace: Workspace, repos: readonly GithubRepo[]): Promise<Project[]> {
    if (repos.length === 0) return [];
    const existing = await trx
      .selectFrom("projects")
      .select(projectColumns)
      .where(
        "github_repo_id",
        "in",
        repos.map((repo) => String(repo.githubRepoId)),
      )
      .forUpdate()
      .execute();
    const known = new Map(existing.map((row) => [Number(row.github_repo_id), toProject(row)]));
    const added: Project[] = [];
    for (const repo of repos) {
      const project = known.get(repo.githubRepoId);
      const changed = await this.upsertProject(trx, workspace.id, { repo, project });
      if (changed !== undefined && (project?.status !== "active" || project.workspaceId !== workspace.id))
        added.push(changed);
    }
    return added;
  }

  private async upsertProject(
    trx: Executor,
    workspaceId: string,
    { repo, project }: { repo: GithubRepo; project: Project | undefined },
  ): Promise<Project | undefined> {
    const values = {
      workspace_id: workspaceId,
      remote: repo.remote,
      is_private: repo.isPrivate,
      status: "active",
    };
    if (project === undefined) {
      const row = await trx
        .insertInto("projects")
        .values({ ...values, github_repo_id: repo.githubRepoId, default_branch: repo.defaultBranch })
        .returning(projectColumns)
        .executeTakeFirstOrThrow();
      return toProject(row);
    }
    const defaultBranch = repo.defaultBranch ?? project.defaultBranch;
    const isUnchanged =
      project.status === "active" &&
      project.workspaceId === workspaceId &&
      project.remote === repo.remote &&
      project.isPrivate === repo.isPrivate &&
      project.defaultBranch === defaultBranch;
    if (isUnchanged) return undefined;
    const row = await trx
      .updateTable("projects")
      .set({ ...values, default_branch: defaultBranch, updated_at: new Date() })
      .where("id", "=", project.id)
      .returning(projectColumns)
      .executeTakeFirstOrThrow();
    return toProject(row);
  }
}
