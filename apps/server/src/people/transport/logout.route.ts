import { type RouteRegistration } from "../../shared/http-server.js";
import { signOut } from "../domain/sign-in.js";
import { cookieNames, cookieOptions, type PeopleRouteOptions } from "./github-login.route.js";

/** `POST /auth/logout`: deletes the session and clears its cookie; 204 whether or not there was one. */
export function logoutRoute(options: Omit<PeopleRouteOptions, "github">): RouteRegistration {
  const { deps, logger, publicUrl } = options;
  return (server) => {
    server.post("/auth/logout", async (request, reply) => {
      const person = await signOut(deps, request.cookies[cookieNames.session]);
      void reply.clearCookie(cookieNames.session, cookieOptions(publicUrl));
      if (person !== undefined) logger.info("auth.signed_out", { correlation_id: request.id, person_id: person.id });
      return reply.code(204).send();
    });
  };
}
