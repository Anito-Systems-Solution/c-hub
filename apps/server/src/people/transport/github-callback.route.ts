import { timingSafeEqual } from "node:crypto";
import { ChubError, toErrorBody } from "@chub/core";
import { type FastifyReply, type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { safeReturnTo, signIn } from "../domain/sign-in.js";
import { sessionMaxAgeSeconds } from "../domain/session.js";
import { cookieNames, cookieOptions, type PeopleRouteOptions } from "./github-login.route.js";

type CallbackRequest = FastifyRequest<{ Querystring: { code?: string; state?: string } }>;

function isSameState(fromCookie: string | undefined, fromGithub: string | undefined): boolean {
  if (fromCookie === undefined || fromGithub === undefined) return false;
  const [a, b] = [Buffer.from(fromCookie), Buffer.from(fromGithub)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * `GET /auth/github/callback?code&state`: checks the state against its cookie, signs the person in through GitHub
 * and redirects to where they started. Codes and session ids never reach a log line.
 */
export function githubCallbackRoute(options: PeopleRouteOptions): RouteRegistration {
  const { deps, logger, publicUrl } = options;
  const refuse = (request: CallbackRequest, reply: FastifyReply, error: ChubError) =>
    reply.code(error.code === "CHUB_E_OAUTH_STATE" ? 400 : 502).send(toErrorBody(error, request.id));

  return (server) => {
    server.get("/auth/github/callback", async (request: CallbackRequest, reply) => {
      const { code, state } = request.query;
      const returnTo = safeReturnTo(request.cookies[cookieNames.returnTo]);
      void reply.clearCookie(cookieNames.state, cookieOptions(publicUrl));
      void reply.clearCookie(cookieNames.returnTo, cookieOptions(publicUrl));
      if (!isSameState(request.cookies[cookieNames.state], state) || code === undefined) {
        const error = new ChubError("CHUB_E_OAUTH_STATE");
        logger.warn("auth.sign_in.failed", { correlation_id: request.id, error: { code: error.code } });
        return refuse(request, reply, error);
      }
      try {
        const { person, sessionId } = await signIn(deps, code);
        void reply.setCookie(cookieNames.session, sessionId, cookieOptions(publicUrl, sessionMaxAgeSeconds));
        logger.info("auth.signed_in", { correlation_id: request.id, person_id: person.id, login: person.login });
        return await reply.redirect(returnTo, 302);
      } catch (err) {
        if (!(err instanceof ChubError && err.code === "CHUB_E_GITHUB_UNAVAILABLE")) throw err;
        logger.error("auth.sign_in.failed", err, {
          correlation_id: request.id,
          github_error: err.details?.github_error,
        });
        return refuse(request, reply, err);
      }
    });
  };
}
