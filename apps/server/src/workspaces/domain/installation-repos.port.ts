import { type GithubRepo } from "./project.js";

/** The repos an installation can see, read from GitHub with an installation token. */
export interface InstallationRepos {
  /** Every page of `GET /installation/repositories`. Throws CHUB_E_GITHUB_UNAVAILABLE when GitHub fails. */
  list(installationId: number): Promise<GithubRepo[]>;
}
