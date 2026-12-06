import { ChubError } from "@chub/core";
import { type RouteRegistration } from "../../shared/http-server.js";
import { toMeBody } from "../domain/person.js";
import { sessionMaxAgeSeconds } from "../domain/session.js";
import { signedInPerson } from "../domain/sign-in.js";
import { cookieNames, cookieOptions, type PeopleRouteOptions } from "./github-login.route.js";

/**
 * `GET /v1/me`: the signed-in Person, or 401 CHUB_E_UNAUTHENTICATED (a client error, so no error line). The cookie's
 * Max-Age is set again, so it slides with the session instead of ending 30 days after sign-in.
 */
export function meRoute(options: Pick<PeopleRouteOptions, "deps" | "publicUrl">): RouteRegistration {
  return (server) => {
    server.get("/v1/me", async (request, reply) => {
      const sessionId = request.cookies[cookieNames.session];
      const person = await signedInPerson(options.deps, sessionId);
      if (person === undefined || sessionId === undefined) throw new ChubError("CHUB_E_UNAUTHENTICATED");
      void reply.setCookie(cookieNames.session, sessionId, cookieOptions(options.publicUrl, sessionMaxAgeSeconds));
      return toMeBody(person);
    });
  };
}
