import { ChubError, type Logger } from "@chub/core";
import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type ReadDependencies, resolvedProject } from "../domain/readable-workspaces.js";

/** The caller of the request (session cookie or CLI token), or throws CHUB_E_UNAUTHENTICATED. */
type PersonOf = (request: FastifyRequest) => Promise<{ id: string; login: string }>;

/**
 * `GET /v1/projects/resolve?remote=<git remote>`: the Workspace and Project of the repo a CLI is in, or 404
 * CHUB_E_PROJECT_NOT_FOUND when chub has no such Project or the caller can't read it.
 */
export function resolveProjectRoute(
  options: ReadDependencies & { personOf: PersonOf; logger: Logger },
): RouteRegistration {
  return (server) => {
    server.get<{ Querystring: { remote?: string } }>("/v1/projects/resolve", async (request) => {
      const person = await options.personOf(request);
      const remote = request.query.remote;
      if (remote === undefined || remote === "")
        throw new ChubError("CHUB_E_VALIDATION", { message: "Add ?remote=<the repo's git remote URL>." });
      const { workspace, project } = await resolvedProject(options, person, remote);
      options.logger.info("project.resolved", {
        correlation_id: request.id,
        person_id: person.id,
        workspace_id: workspace.id,
        project_id: project.id,
      });
      return {
        workspace: { id: workspace.id, github_login: workspace.githubLogin },
        project: { id: project.id, remote: project.remote },
      };
    });
  };
}
