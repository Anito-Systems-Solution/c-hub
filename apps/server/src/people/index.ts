// The people feature (M0-07a): a Person signs in with GitHub and keeps a server-side session.
import fastifyCookie from "@fastify/cookie";
import { type RouteRegistration } from "../shared/http-server.js";
import { githubCallbackRoute } from "./transport/github-callback.route.js";
import { githubLoginRoute, type PeopleRouteOptions } from "./transport/github-login.route.js";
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
