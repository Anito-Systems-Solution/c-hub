// The people feature (M0-07a): a Person signs in with GitHub and keeps a server-side session.
import { ChubError } from "@chub/core";
import fastifyCookie from "@fastify/cookie";
import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../shared/http-server.js";
import { type Person } from "./domain/person.js";
import { signedInPerson, type SignInDependencies } from "./domain/sign-in.js";
import { githubCallbackRoute } from "./transport/github-callback.route.js";
import { cookieNames, githubLoginRoute, type PeopleRouteOptions } from "./transport/github-login.route.js";
import { logoutRoute } from "./transport/logout.route.js";
import { meRoute } from "./transport/me.route.js";

export { GithubAppIdentity } from "./infra/github-identity.github.js";
export { PgPersonStore } from "./infra/person-store.pg.js";
export { PgSessionStore } from "./infra/session-store.pg.js";

/** Cookie parsing, then the sign-in, `/v1/me` and sign-out routes. */
export function peopleRoutes(options: PeopleRouteOptions): RouteRegistration[] {
  const cookies: RouteRegistration = (server) => {
    void server.register(fastifyCookie);
  };
  return [cookies, githubLoginRoute(options), githubCallbackRoute(options), meRoute(options), logoutRoute(options)];
}

/** The signed-in Person of a request's session cookie, or CHUB_E_UNAUTHENTICATED (401). Other features' routes use it. */
export function personOfRequest(
  deps: Pick<SignInDependencies, "people" | "sessions">,
): (request: FastifyRequest) => Promise<Person> {
  return async (request) => {
    const person = await signedInPerson(deps, request.cookies[cookieNames.session]);
    if (person === undefined) throw new ChubError("CHUB_E_UNAUTHENTICATED");
    return person;
  };
}
