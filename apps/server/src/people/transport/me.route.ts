import { type FastifyRequest } from "fastify";
import { bearerTokenOf } from "../../shared/authenticate.js";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type Person, toMeBody } from "../domain/person.js";
import { sessionMaxAgeSeconds } from "../domain/session.js";
import { cookieNames, cookieOptions } from "./github-login.route.js";

/**
 * `GET /v1/me`: the caller (session cookie or CLI token), or 401 CHUB_E_UNAUTHENTICATED (a client error, so no error
 * line). A session cookie's Max-Age is set again, so it slides with the session instead of ending 30 days after sign-in.
 */
export function meRoute(options: {
  publicUrl: string;
  personOf: (request: FastifyRequest) => Promise<Person>;
}): RouteRegistration {
  return (server) => {
    server.get("/v1/me", async (request, reply) => {
      const person = await options.personOf(request);
      const sessionId = request.cookies[cookieNames.session];
      if (sessionId !== undefined && bearerTokenOf(request) === undefined)
        void reply.setCookie(cookieNames.session, sessionId, cookieOptions(options.publicUrl, sessionMaxAgeSeconds));
      return toMeBody(person);
    });
  };
}
