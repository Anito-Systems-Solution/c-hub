// The people feature (M0-07a, M0-09a): a Person signs in with GitHub and keeps a server-side session, or approves a
// CLI in the browser (device login) and the CLI calls the API with its own CLI token.
import { type Logger } from "@chub/core";
import fastifyCookie from "@fastify/cookie";
import { type FastifyRequest } from "fastify";
import { authenticate } from "../shared/authenticate.js";
import { type RouteRegistration } from "../shared/http-server.js";
import { type CliTokenStore } from "./domain/cli-token-store.port.js";
import { DeviceLogin } from "./domain/device-authorization.js";
import { type DeviceStore } from "./domain/device-store.port.js";
import { type Person } from "./domain/person.js";
import { cliTokenPerson, signedInPerson, type SignInDependencies } from "./domain/sign-in.js";
import { deviceCodeRoute } from "./transport/device-code.route.js";
import { deviceDecisionRoutes } from "./transport/device-decision.route.js";
import { deviceTokenRoute } from "./transport/device-token.route.js";
import { githubCallbackRoute } from "./transport/github-callback.route.js";
import { cookieNames, githubLoginRoute, type PeopleRouteOptions } from "./transport/github-login.route.js";
import { logoutRoute } from "./transport/logout.route.js";
import { meRoute } from "./transport/me.route.js";

export { GithubAppIdentity } from "./infra/github-identity.github.js";
export { PgCliTokenStore } from "./infra/cli-token-store.pg.js";
export { PgDeviceStore } from "./infra/device-store.pg.js";
export { PgPersonStore } from "./infra/person-store.pg.js";
export { PgSessionStore } from "./infra/session-store.pg.js";

/** Every store the feature uses: sign-in's, plus device login's and CLI tokens'. */
export type PeopleDependencies = SignInDependencies & { devices: DeviceStore; tokens: CliTokenStore };

/**
 * The caller of a request: the Person of its `Authorization: Bearer chub_cli_…` token or of its session cookie, or
 * CHUB_E_UNAUTHENTICATED (401). Every `/v1` route that needs a caller uses it (shared/authenticate.ts).
 */
export function personOfRequest(
  deps: Pick<PeopleDependencies, "people" | "sessions" | "tokens">,
  logger: Logger,
): (request: FastifyRequest) => Promise<Person> {
  return authenticate<Person>(
    {
      sessionCookie: cookieNames.session,
      bySession: (sessionId) => signedInPerson(deps, sessionId),
      byCliToken: (token) => cliTokenPerson(deps, token),
    },
    logger,
  );
}

/**
 * The signed-in Person of a request's session cookie only: approving a device needs the browser, so a CLI token
 * can't approve another machine. A bearer token is refused (and logged as `cli_token.rejected`).
 */
function browserPersonOf(deps: Pick<PeopleDependencies, "people" | "sessions">, logger: Logger) {
  return authenticate<Person>(
    {
      sessionCookie: cookieNames.session,
      bySession: (sessionId) => signedInPerson(deps, sessionId),
      byCliToken: () => Promise.resolve(undefined),
    },
    logger,
  );
}

/** Cookie parsing, then the sign-in, `/v1/me`, sign-out and device login routes. */
export function peopleRoutes(
  options: PeopleRouteOptions & { deps: PeopleDependencies; now: () => Date },
): RouteRegistration[] {
  const { deps, logger, publicUrl } = options;
  const cookies: RouteRegistration = (server) => {
    void server.register(fastifyCookie);
  };
  const personOf = personOfRequest(deps, logger);
  const device = {
    login: new DeviceLogin({ devices: deps.devices, now: options.now }),
    people: deps.people,
    personOf: browserPersonOf(deps, logger),
    logger,
    publicUrl,
  };
  return [
    cookies,
    githubLoginRoute(options),
    githubCallbackRoute(options),
    meRoute({ publicUrl, personOf }),
    logoutRoute(options),
    deviceCodeRoute(device),
    deviceTokenRoute(device),
    deviceDecisionRoutes(device),
  ];
}
