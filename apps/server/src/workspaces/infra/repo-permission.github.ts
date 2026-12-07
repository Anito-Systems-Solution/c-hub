import { ChubError } from "@chub/core";
import { type GithubApp } from "../../shared/github-app.github.js";
import { type AccessLevel, type ProjectPermission } from "../domain/repo-permission.port.js";

const levels: Record<string, AccessLevel> = {
  admin: "write",
  maintain: "write",
  write: "write",
  triage: "read",
  read: "read",
};

const isNotFound = (err: unknown): boolean =>
  err instanceof ChubError && err.cause instanceof Error && "status" in err.cause && err.cause.status === 404;

/** `GET /repos/{owner}/{repo}/collaborators/{login}/permission` with the installation's token. */
export class GithubProjectPermission implements ProjectPermission {
  constructor(private readonly app: GithubApp) {}

  async levelFor(installationId: number, remote: string, login: string): Promise<AccessLevel> {
    const [, owner = "", repo = ""] = remote.split("/");
    const request = await this.app.forInstallation(installationId);
    try {
      const response = await request("GET /repos/{owner}/{repo}/collaborators/{username}/permission", {
        owner,
        repo,
        username: login,
      });
      return levels[(response.data as { permission: string }).permission] ?? "none";
    } catch (err) {
      // GitHub answers 404 for a login that isn't a collaborator.
      if (isNotFound(err)) return "none";
      throw err;
    }
  }
}
