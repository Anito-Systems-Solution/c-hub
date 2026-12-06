import { ChubError } from "@chub/core";
import { type RouteRegistration } from "../../shared/http-server.js";
import { toMeBody } from "../domain/person.js";
import { signedInPerson } from "../domain/sign-in.js";
import { cookieNames, type PeopleRouteOptions } from "./github-login.route.js";

/** `GET /v1/me`: the signed-in Person, or 401 CHUB_E_UNAUTHENTICATED (a client error, so no error line). */
export function meRoute(options: Pick<PeopleRouteOptions, "deps">): RouteRegistration {
  return (server) => {
    server.get("/v1/me", async (request) => {
      const person = await signedInPerson(options.deps, request.cookies[cookieNames.session]);
      if (person === undefined) throw new ChubError("CHUB_E_UNAUTHENTICATED");
      return toMeBody(person);
    });
  };
}
