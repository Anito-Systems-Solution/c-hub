import { timingSafeEqual } from "node:crypto";
import { ChubError, errorRegistry, toErrorBody } from "@chub/core";
import { type FastifyReply, type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { safeReturnTo, signIn } from "../domain/sign-in.js";
import { sessionMaxAgeSeconds } from "../domain/session.js";
import { cookieNames, cookieOptions, type PeopleRouteOptions } from "./github-login.route.js";

type CallbackRequest = FastifyRequest<{ Querystring: { code?: string; state?: string; error?: string } }>;

function isSameState(fromCookie: string | undefined, fromGithub: string | undefined): boolean {
  if (fromCookie === undefined || fromGithub === undefined) return false;
  const [a, b] = [Buffer.from(fromCookie), Buffer.from(fromGithub)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Why the callback can't sign in: a state unlike its cookie, or GitHub sending an `error` (access_denied) instead of a code. */
function codeOrRefusal(request: CallbackRequest): string | ChubError {
  const { code, state, error } = request.query;
  if (!isSameState(request.cookies[cookieNames.state], state)) return new ChubError("CHUB_E_OAUTH_STATE");
  if (code !== undefined) return code;
  return new ChubError("CHUB_E_GITHUB_UNAVAILABLE", { details: { github_error: error ?? "no_code" } });
}

/**
 * `GET /auth/github/callback?code&state`: checks the state against its cookie, signs the person in through GitHub
 * and redirects to where they started. Codes and session ids never reach a log line.
 */
export function githubCallbackRoute(options: PeopleRouteOptions): RouteRegistration {
  const { deps, logger, publicUrl } = options;
  const refuse = (request: CallbackRequest, reply: FastifyReply, error: ChubError) =>
    reply.code(errorRegistry[error.code].httpStatus).send(toErrorBody(error, request.id));

  return (server) => {
    server.get("/auth/github/callback", async (request: CallbackRequest, reply) => {
      const returnTo = safeReturnTo(request.cookies[cookieNames.returnTo]);
      void reply.clearCookie(cookieNames.state, cookieOptions(publicUrl));
      void reply.clearCookie(cookieNames.returnTo, cookieOptions(publicUrl));
      const code = codeOrRefusal(request);
      if (code instanceof ChubError) {
        const error = code;
        const githubError = error.details?.github_error;
        logger.warn("auth.sign_in.failed", {
          correlation_id: request.id,
          error: { code: error.code },
          github_error: githubError,
        });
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
