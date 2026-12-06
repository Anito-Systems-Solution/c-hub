import { randomBytes } from "node:crypto";
import { type Logger } from "@chub/core";
import { type CookieSerializeOptions } from "@fastify/cookie";
import { type RouteRegistration } from "../../shared/http-server.js";
import { safeReturnTo, type SignInDependencies } from "../domain/sign-in.js";

export const cookieNames = {
  session: "chub_session",
  state: "chub_oauth_state",
  returnTo: "chub_oauth_return_to",
} as const;

/** What every sign-in route needs: the feature's stores, the logger and where chub and GitHub are. */
export interface PeopleRouteOptions {
  deps: SignInDependencies;
  logger: Logger;
  /** CHUB_PUBLIC_URL, without a trailing slash. */
  publicUrl: string;
  github: { clientId: string; webUrl: string };
}

/** HttpOnly and SameSite=Lax always; Secure unless chub runs on plain-HTTP localhost (development and tests). */
export function cookieOptions(publicUrl: string, maxAgeSeconds?: number): CookieSerializeOptions {
  const options: CookieSerializeOptions = {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !publicUrl.startsWith("http://localhost"),
  };
  if (maxAgeSeconds !== undefined) options.maxAge = maxAgeSeconds;
  return options;
}

const stateMaxAgeSeconds = 10 * 60;

/** `GET /auth/github/login?return_to=/path`: remembers a random state and where to return, then sends to GitHub. */
export function githubLoginRoute(options: PeopleRouteOptions): RouteRegistration {
  const { logger, publicUrl, github } = options;
  return (server) => {
    server.get<{ Querystring: { return_to?: string } }>("/auth/github/login", async (request, reply) => {
      const state = randomBytes(32).toString("base64url");
      const authorize = new URL(`${github.webUrl}/login/oauth/authorize`);
      authorize.searchParams.set("client_id", github.clientId);
      authorize.searchParams.set("redirect_uri", `${publicUrl}/auth/github/callback`);
      authorize.searchParams.set("state", state);
      const cookie = cookieOptions(publicUrl, stateMaxAgeSeconds);
      void reply.setCookie(cookieNames.state, state, cookie);
      void reply.setCookie(cookieNames.returnTo, safeReturnTo(request.query.return_to), cookie);
      logger.info("auth.sign_in.started", { correlation_id: request.id });
      return reply.redirect(authorize.toString(), 302);
    });
  };
}
