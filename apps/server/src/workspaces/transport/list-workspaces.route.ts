import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type ReadDependencies, readableWorkspaces } from "../domain/readable-workspaces.js";

/** The signed-in Person of the request, or throws CHUB_E_UNAUTHENTICATED. */
type PersonOf = (request: FastifyRequest) => Promise<{ id: string; login: string }>;

/** `GET /v1/workspaces`: the Workspaces and Projects the signed-in Person can read on GitHub. */
export function listWorkspacesRoute(options: ReadDependencies & { personOf: PersonOf }): RouteRegistration {
  return (server) => {
    server.get("/v1/workspaces", async (request) => {
      const person = await options.personOf(request);
      const readable = await readableWorkspaces(options, person);
      return readable.map(({ workspace, projects }) => ({
        id: workspace.id,
        github_login: workspace.githubLogin,
        status: workspace.status,
        projects: projects.map((project) => ({
          id: project.id,
          remote: project.remote,
          default_branch: project.defaultBranch,
          is_private: project.isPrivate,
        })),
      }));
    });
  };
}
