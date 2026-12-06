/** A repo removed from the installation stays as a `removed` Project, its data kept. */
export type ProjectStatus = "active" | "removed";

/** A repo the installation can see, identified by GitHub's repo id so a rename keeps the Project. */
export interface GithubRepo {
  githubRepoId: number;
  /** `github.com/<owner>/<repo>`, lower-cased (canonical-remote.ts). */
  remote: string;
  /** Null when GitHub didn't say: `installation_repositories` payloads leave it out. */
  defaultBranch: string | null;
  isPrivate: boolean;
}

/** A Project (GLOSSARY.md): one repo of a Workspace, identified by its remote. */
export interface Project extends GithubRepo {
  id: string;
  workspaceId: string;
  status: ProjectStatus;
}
