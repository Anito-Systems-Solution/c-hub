import { ChubError, type Logger } from "@chub/core";
import { type FastifyRequest } from "fastify";

/** How each credential becomes the caller, or undefined when it names no one. The people feature provides them. */
export interface Credentials<Caller> {
  /** The session cookie's name. */
  sessionCookie: string;
  bySession: (sessionId: string) => Promise<Caller | undefined>;
  byCliToken: (token: string) => Promise<Caller | undefined>;
}

const bearer = /^Bearer\s+(?<token>\S+)\s*$/i;

/** The bearer token of an `Authorization: Bearer …` header, if there is one. */
export function bearerTokenOf(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  return header === undefined ? undefined : bearer.exec(header)?.groups?.token;
}

/**
 * The cookie-or-bearer check every `/v1` route that needs a caller uses: `Authorization: Bearer chub_cli_…` (the CLI)
 * when the header is there, else the session cookie (the browser). Anyone else gets 401 CHUB_E_UNAUTHENTICATED; a
 * refused CLI token is logged as `cli_token.rejected`, never with its value.
 */
export function authenticate<Caller>(
  credentials: Credentials<Caller>,
  logger: Logger,
): (request: FastifyRequest) => Promise<Caller> {
  return async (request) => {
    const token = bearerTokenOf(request);
    if (token !== undefined) {
      const caller = await credentials.byCliToken(token);
      if (caller !== undefined) return caller;
      logger.warn("cli_token.rejected", { correlation_id: request.id });
      throw new ChubError("CHUB_E_UNAUTHENTICATED");
    }
    const sessionId = request.cookies[credentials.sessionCookie];
    const caller = sessionId === undefined || sessionId === "" ? undefined : await credentials.bySession(sessionId);
    if (caller === undefined) throw new ChubError("CHUB_E_UNAUTHENTICATED");
    return caller;
  };
}
