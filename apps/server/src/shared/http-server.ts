import {
  ChubError,
  CORRELATION_ID_HEADER,
  errorRegistry,
  type Logger,
  newCorrelationId,
  REDACTED,
  toErrorBody,
} from "@chub/core";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from "fastify";

/** A feature's routes, registered on the server by the composition root. */
export type RouteRegistration = (server: FastifyInstance) => void;

export interface HttpServerOptions {
  logger: Logger;
  /** Milliseconds from a monotonic clock, for `duration_ms`. */
  now: () => number;
  routes: readonly RouteRegistration[];
}

function correlationIdOf(request: { headers: Record<string, string | string[] | undefined> }): string {
  const header = request.headers[CORRELATION_ID_HEADER];
  return typeof header === "string" && header.length > 0 ? header : newCorrelationId();
}

/** A client error Fastify raised itself (bad JSON, wrong content type) becomes CHUB_E_VALIDATION; the rest are 500s. */
function toChubError(err: FastifyError): ChubError | FastifyError {
  if (err instanceof ChubError) return err;
  const isClientError = err.statusCode !== undefined && err.statusCode < 500;
  return isClientError ? new ChubError("CHUB_E_VALIDATION", { message: err.message, cause: err }) : err;
}

function statusOf(err: unknown): number {
  return err instanceof ChubError ? errorRegistry[err.code].httpStatus : 500;
}

/** Query parameters that carry a credential: the OAuth callback's code and state (M0-07a). */
const secretQueryParameters = ["code", "state"];

/** The request's path for a log line, with secret query values blanked. */
function loggedPath(url: string): string {
  const queryAt = url.indexOf("?");
  if (queryAt === -1) return url;
  const query = new URLSearchParams(url.slice(queryAt + 1));
  for (const name of secretQueryParameters) if (query.has(name)) query.set(name, REDACTED);
  return `${url.slice(0, queryAt)}?${query.toString()}`;
}

function requestFields(request: FastifyRequest): { method: string; path: string; correlation_id: string } {
  return { method: request.method, path: loggedPath(request.url), correlation_id: request.id };
}

/**
 * The Fastify server: a correlation id on every request (taken from `x-chub-correlation-id` or created) echoed on
 * every response, one `http.request.completed` line per request, and coded error bodies, never a bare 500.
 */
export function createHttpServer(options: HttpServerOptions): FastifyInstance {
  const { logger, now } = options;
  const server = Fastify({ logger: false, genReqId: correlationIdOf });
  const startedAt = new WeakMap<FastifyRequest, number>();

  server.addHook("onRequest", (request, reply, done) => {
    startedAt.set(request, now());
    void reply.header(CORRELATION_ID_HEADER, request.id);
    done();
  });
  server.addHook("onResponse", (request, reply, done) => {
    const duration = now() - (startedAt.get(request) ?? now());
    logger.info("http.request.completed", {
      ...requestFields(request),
      status: reply.statusCode,
      duration_ms: Math.round(duration),
    });
    done();
  });
  server.setErrorHandler(async (err: FastifyError, request, reply) => {
    const error = toChubError(err);
    const status = statusOf(error);
    if (status >= 500) logger.error("http.request.failed", error, requestFields(request));
    return reply.code(status).send(toErrorBody(error, request.id));
  });
  server.setNotFoundHandler(async (request, reply) =>
    reply.code(404).send(toErrorBody(new ChubError("CHUB_E_NOT_FOUND"), request.id)),
  );
  for (const register of options.routes) register(server);
  return server;
}
