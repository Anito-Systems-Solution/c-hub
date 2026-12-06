import { type GithubApp } from "../../shared/github-app.github.js";
import { canonicalRemote } from "../domain/canonical-remote.js";
import { type InstallationRepos } from "../domain/installation-repos.port.js";
import { type GithubRepo } from "../domain/project.js";

const perPage = 100;

interface RepoAnswer {
  id: number;
  full_name: string;
  default_branch?: string;
  private: boolean;
}

interface RepositoriesAnswer {
  total_count: number;
  repositories: RepoAnswer[];
}

function toGithubRepo(repo: RepoAnswer): GithubRepo {
  return {
    githubRepoId: repo.id,
    remote: canonicalRemote(repo.full_name),
    defaultBranch: repo.default_branch ?? null,
    isPrivate: repo.private,
  };
}

/** `GET /installation/repositories`, every page, with the installation's token. */
export class GithubInstallationRepos implements InstallationRepos {
  constructor(private readonly app: GithubApp) {}

  async list(installationId: number): Promise<GithubRepo[]> {
    const request = await this.app.forInstallation(installationId);
    const repos: GithubRepo[] = [];
    for (let page = 1; ; page += 1) {
      const response = await request("GET /installation/repositories", { per_page: perPage, page });
      const answer = response.data as RepositoriesAnswer;
      repos.push(...answer.repositories.map(toGithubRepo));
      if (answer.repositories.length < perPage || repos.length >= answer.total_count) return repos;
    }
  }
}
