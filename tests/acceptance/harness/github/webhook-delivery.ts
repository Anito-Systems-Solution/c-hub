// Webhook deliveries (M0-14): replay posts the cassette's recorded deliveries; record and live read the test App's
// delivery log on GitHub and re-post those. Either way each is signed with the test webhook secret.
import { createHmac, randomUUID } from "node:crypto";
import { TEST_SECRETS } from "../test-secrets.js";
import { appCredentials, appJwt, githubHeaders } from "./app-jwt.js";
import type { RecordedWebhook } from "./cassette.js";
import { realSandboxRepo, type ProxySession } from "./proxy-session.js";
import { startedProxy } from "./replay-proxy.js";

/** GitHub's `X-Hub-Signature-256`: `sha256=` and the hex HMAC of the raw body. */
export function sign(payload: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
}

export interface DeliveryOptions {
  /** Only these events (`installation`, `issues`, …). */
  events?: string[];
  /** Only deliveries GitHub made at or after this time (record and live); defaults to the scenario's start. */
  since?: Date;
  /** Only deliveries for this sandbox kind's installation (record and live). */
  installationOnly?: boolean;
  /** At most this many, the most recent first. */
  limit?: number;
}

interface DeliverySummary {
  id: number;
  event: string;
  action: string | null;
  delivered_at: string;
  installation_id: number | null;
}

interface DeliveryDetail {
  event: string;
  action: string | null;
  request: { payload: unknown };
}

/** Straight to api.github.com, not through the proxy: the delivery log is the harness's business, not the scenario's. */
async function githubGet<T>(path: string, jwt: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: githubHeaders(jwt),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GET ${path} answered ${String(response.status)}`);
  return (await response.json()) as T;
}

async function installationIdOf(session: ProxySession, jwt: string): Promise<number> {
  const { id } = await githubGet<{ id: number }>(`/repos/${realSandboxRepo(session.kind)}/installation`, jwt);
  return id;
}

async function fromDeliveryLog(session: ProxySession, options: DeliveryOptions): Promise<RecordedWebhook[]> {
  const jwt = appJwt(appCredentials(session.mode));
  const since = options.since ?? session.startedAt;
  const installationId = options.installationOnly === true ? await installationIdOf(session, jwt) : undefined;
  const summaries = await githubGet<DeliverySummary[]>("/app/hook/deliveries?per_page=100", jwt);
  const chosen = summaries
    .filter((delivery) => new Date(delivery.delivered_at) >= since)
    .filter((delivery) => options.events?.includes(delivery.event) ?? true)
    .filter((delivery) => installationId === undefined || delivery.installation_id === installationId)
    .slice(0, options.limit);
  const webhooks: RecordedWebhook[] = [];
  // Oldest first, the order GitHub sent them in.
  for (const { id } of chosen.reverse()) {
    const detail = await githubGet<DeliveryDetail>(`/app/hook/deliveries/${String(id)}`, jwt);
    const payload = JSON.parse(session.placeholders.toPlaceholder(JSON.stringify(detail.request.payload))) as unknown;
    webhooks.push({ event: detail.event, ...(detail.action ? { action: detail.action } : {}), payload });
  }
  return webhooks;
}

function fromCassette(session: ProxySession, options: DeliveryOptions): RecordedWebhook[] {
  const matching = session.cassette.webhooks.filter((webhook) => options.events?.includes(webhook.event) ?? true);
  return options.limit === undefined ? matching : matching.slice(-options.limit);
}

/**
 * Posts the scenario's webhook deliveries to `targetUrl` (the chub server's webhook endpoint), each with a fresh
 * `X-GitHub-Delivery` and signed with TEST_SECRETS.webhookSecret, and returns the receiver's answers.
 */
export async function deliverWebhooks(targetUrl: string, options: DeliveryOptions = {}): Promise<Response[]> {
  const proxy = startedProxy();
  const session = proxy.current;
  const webhooks = session.mode === "replay" ? fromCassette(session, options) : await fromDeliveryLog(session, options);
  if (session.mode === "record") for (const webhook of webhooks) session.recordWebhook(webhook);
  const responses: Response[] = [];
  for (const webhook of webhooks) {
    const body = JSON.stringify(webhook.payload);
    const delivery = randomUUID();
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-github-event": webhook.event,
        "x-github-delivery": delivery,
        "x-hub-signature-256": sign(body, TEST_SECRETS.webhookSecret),
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    proxy.log({ event: "webhook.replayed", webhook: webhook.event, delivery, status: response.status });
    responses.push(response);
  }
  return responses;
}
