// `POST /v1/github/webhooks` (M0-08a): GitHub's signed deliveries, verified on the raw body, processed once per
// X-GitHub-Delivery id and dispatched to the handler registered for their event.
import { createHmac, timingSafeEqual } from "node:crypto";
import { ChubError, errorRegistry, type Logger, toErrorBody } from "@chub/core";
import { type FastifyReply, type FastifyRequest } from "fastify";
import { type RouteRegistration } from "./http-server.js";

/** GitHub's payload limit. */
const bodyLimit = 25 * 1024 * 1024;
const signaturePrefix = "sha256=";

/** True when `header` is GitHub's `X-Hub-Signature-256` for `rawBody`: `sha256=` and the hex HMAC-SHA256. */
export function isValidSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (header?.startsWith(signaturePrefix) !== true) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(header.slice(signaturePrefix.length), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** One delivery as a handler sees it. */
export interface WebhookDelivery {
  event: string;
  action: string | undefined;
  deliveryId: string;
  correlationId: string;
  payload: unknown;
}

/** What a handler did: `ignored` for an action it doesn't act on. Errors are thrown, coded. */
type WebhookOutcome = "processed" | "ignored";
export type WebhookHandler = (delivery: WebhookDelivery) => Promise<WebhookOutcome>;

/** The deliveries already processed (webhook-deliveries.pg.ts). */
interface DeliveryLog {
  isProcessed(deliveryId: string): Promise<boolean>;
  record(deliveryId: string, event: string): Promise<void>;
}

export interface GithubWebhookOptions {
  /** CHUB_GITHUB_WEBHOOK_SECRET. */
  secret: string;
  deliveries: DeliveryLog;
  /** Handlers by event name (`installation`, `installation_repositories`, …). */
  handlers: Readonly<Record<string, WebhookHandler>>;
  logger: Logger;
}

const headerOf = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

function parsed(rawBody: Buffer): { payload: unknown; action: string | undefined } {
  try {
    const payload = JSON.parse(rawBody.toString("utf8")) as unknown;
    const action = (payload as { action?: unknown } | null)?.action;
    return { payload, action: typeof action === "string" ? action : undefined };
  } catch (err) {
    throw new ChubError("CHUB_E_VALIDATION", { message: "The webhook body isn't JSON.", cause: err });
  }
}

function refuse(request: FastifyRequest, reply: FastifyReply, error: ChubError) {
  return reply.code(errorRegistry[error.code].httpStatus).send(toErrorBody(error, request.id));
}

/** Handles one delivery: signature, duplicate check, dispatch, then the delivery is recorded as processed. */
function receiver(options: GithubWebhookOptions) {
  const { secret, deliveries, handlers, logger } = options;
  return async (request: FastifyRequest<{ Body: Buffer }>, reply: FastifyReply) => {
    const event = headerOf(request, "x-github-event");
    const deliveryId = headerOf(request, "x-github-delivery");
    const fields = { correlation_id: request.id, event, delivery_id: deliveryId };
    if (!isValidSignature(request.body, headerOf(request, "x-hub-signature-256"), secret)) {
      logger.warn("webhook.rejected", { ...fields, error: { code: "CHUB_E_WEBHOOK_SIGNATURE" } });
      return refuse(request, reply, new ChubError("CHUB_E_WEBHOOK_SIGNATURE"));
    }
    logger.info("webhook.received", fields);
    if (event === undefined || deliveryId === undefined)
      throw new ChubError("CHUB_E_VALIDATION", { message: "X-GitHub-Event and X-GitHub-Delivery are required." });
    const { payload, action } = parsed(request.body);
    if (await deliveries.isProcessed(deliveryId)) {
      logger.info("webhook.duplicate", { ...fields, action });
      return reply.code(200).send({ duplicate: true });
    }
    const handler = handlers[event];
    const startedAt = performance.now();
    const outcome = handler
      ? await handler({ event, action, deliveryId, correlationId: request.id, payload })
      : "ignored";
    await deliveries.record(deliveryId, event);
    if (outcome === "ignored") {
      logger.info("webhook.ignored", { ...fields, action });
      return reply.code(202).send({ ignored: true });
    }
    logger.info("webhook.processed", { ...fields, action, duration_ms: Math.round(performance.now() - startedAt) });
    return reply.code(200).send({ processed: true });
  };
}

/**
 * Verifies the signature (a bad one answers 401 and changes nothing), answers a delivery id already processed as a
 * duplicate, and runs the event's handler; the delivery is recorded only once its handler succeeded, so a failed
 * delivery (502 when GitHub was down) is processed again when GitHub redelivers it.
 */
export function githubWebhookRoute(options: GithubWebhookOptions): RouteRegistration {
  const receive = receiver(options);
  return (server) => {
    // The signature covers the exact bytes GitHub sent, so this route keeps the body raw; other routes still parse it.
    void server.register((scope, _options, done) => {
      scope.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit }, (_request, body, parse) => {
        parse(null, body);
      });
      scope.post("/v1/github/webhooks", { bodyLimit }, receive);
      done();
    });
  };
}
