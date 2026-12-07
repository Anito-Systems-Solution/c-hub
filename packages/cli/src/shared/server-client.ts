// Calls to the chub server: every request carries the command's correlation id and gives up after a timeout.
import { ChubError, CORRELATION_ID_HEADER, type Logger } from "@chub/core";

const REQUEST_TIMEOUT_MS = 8000;

/** An error the server answered with, kept with the server's own code and correlation id. */
export class RemoteError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  readonly correlationId: string | undefined;
  readonly status: number;

  constructor(fields: {
    code: string;
    message: string;
    hint?: string | undefined;
    correlationId?: string | undefined;
    status: number;
  }) {
    super(fields.message);
    this.name = "RemoteError";
    this.code = fields.code;
    this.hint = fields.hint;
    this.correlationId = fields.correlationId;
    this.status = fields.status;
  }
}

export interface Reply {
  status: number;
  ok: boolean;
  body: unknown;
}

export interface ServerClient {
  readonly server: string;
  request(method: "GET" | "POST", path: string, options?: { body?: unknown; token?: string }): Promise<Reply>;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** The server's `{ error: { code, message, hint, correlation_id } }` body (or its device-flow variant) as an error. */
export function remoteErrorOf(reply: Reply): RemoteError {
  const body = asRecord(reply.body);
  const fields = typeof body.error === "object" ? asRecord(body.error) : body;
  return new RemoteError({
    code: asString(fields.code) ?? "CHUB_E_INTERNAL",
    message:
      asString(fields.message) ?? asString(fields.error_description) ?? `The server answered ${String(reply.status)}.`,
    hint: asString(fields.hint),
    correlationId: asString(fields.correlation_id),
    status: reply.status,
  });
}

/** The reply's body when it succeeded; a RemoteError otherwise. */
export function bodyOf(reply: Reply): Record<string, unknown> {
  if (!reply.ok) throw remoteErrorOf(reply);
  return asRecord(reply.body);
}

export function createServerClient(options: { server: string; correlationId: string; logger: Logger }): ServerClient {
  const { server, correlationId } = options;
  return {
    server,
    async request(method, path, { body, token } = {}) {
      const headers: Record<string, string> = { [CORRELATION_ID_HEADER]: correlationId };
      if (body !== undefined) headers["content-type"] = "application/json";
      if (token !== undefined) headers.authorization = `Bearer ${token}`;
      const started = Date.now();
      let response: Response;
      try {
        response = await fetch(`${server}${path}`, {
          method,
          headers,
          body: body === undefined ? null : JSON.stringify(body),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        const unreachable = new ChubError("CHUB_E_SERVER_UNREACHABLE", {
          message: `Couldn't reach the chub server at ${server}.`,
          cause: err,
        });
        options.logger.error("cli.request.failed", unreachable, {
          method,
          path: path.split("?")[0],
          duration_ms: Date.now() - started,
        });
        throw unreachable;
      }
      options.logger.info("cli.request.completed", {
        method,
        path: path.split("?")[0],
        status: response.status,
        duration_ms: Date.now() - started,
      });
      const answer: unknown = await response.json().catch(() => undefined);
      return { status: response.status, ok: response.ok, body: answer };
    },
  };
}
