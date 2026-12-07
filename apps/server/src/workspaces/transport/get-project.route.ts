import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type ReadDependencies, readableProject } from "../domain/readable-workspaces.js";

/** The signed-in Person of the request, or throws CHUB_E_UNAUTHENTICATED. */
type PersonOf = (request: FastifyRequest) => Promise<{ id: string; login: string }>;

/** `GET /v1/projects/:id`: the Project, or 404 CHUB_E_NOT_FOUND when it doesn't exist or isn't readable. */
export function getProjectRoute(options: ReadDependencies & { personOf: PersonOf }): RouteRegistration {
  return (server) => {
    server.get<{ Params: { id: string } }>("/v1/projects/:id", async (request) => {
      const person = await options.personOf(request);
      const project = await readableProject(options, person, request.params.id);
      return {
        id: project.id,
        workspace_id: project.workspaceId,
        remote: project.remote,
        default_branch: project.defaultBranch,
        is_private: project.isPrivate,
      };
    });
  };
}
