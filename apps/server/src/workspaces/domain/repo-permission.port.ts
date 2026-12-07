/** What a Person may do in a Project's repo: `write` includes read. */
export type AccessLevel = "write" | "read" | "none";

/** GitHub's answer to "what may this login do in this repo?", asked with the Workspace's installation token. */
export interface ProjectPermission {
  /** Throws CHUB_E_GITHUB_UNAVAILABLE when GitHub can't answer; a login with no access is `none`, not an error. */
  levelFor(installationId: number, remote: string, login: string): Promise<AccessLevel>;
}
