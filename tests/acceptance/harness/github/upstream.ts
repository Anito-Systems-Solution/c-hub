// Record and live (M0-14): a request forwarded to the real GitHub with the sandbox's real names, and its answer
// brought back with placeholders. `/_web/…` goes to github.com, everything else to api.github.com.
import type { IncomingHttpHeaders } from "node:http";
import type { Placeholders, RecordedResponse } from "./cassette.js";
import { parseBody } from "./request-match.js";

export const webPrefix = "/_web";

/** Headers a client must not pass on: hop-by-hop ones, and ones fetch sets itself. */
const notForwarded = new Set([
  "host",
  "connection",
  "keep-alive",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
]);
/** Response headers worth keeping in a cassette and replaying. */
const replayedHeaders = ["content-type", "location", "link", "x-github-media-type"];

function upstreamUrl(pathAndQuery: string): string {
  if (pathAndQuery.startsWith(`${webPrefix}/`)) return `https://github.com${pathAndQuery.slice(webPrefix.length)}`;
  return `https://api.github.com${pathAndQuery}`;
}

function forwardedHeaders(headers: IncomingHttpHeaders): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || notForwarded.has(name)) continue;
    out.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  return out;
}

export interface Forwarded {
  method: string;
  pathAndQuery: string;
  headers: IncomingHttpHeaders;
  body: string;
}

/** Forwards a client request and returns GitHub's answer in cassette form, with placeholders. */
export async function forward(request: Forwarded, placeholders: Placeholders): Promise<RecordedResponse> {
  const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.body !== "";
  const response = await fetch(upstreamUrl(placeholders.toReal(request.pathAndQuery)), {
    method: request.method,
    headers: forwardedHeaders(request.headers),
    ...(hasBody ? { body: placeholders.toReal(request.body) } : {}),
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  const headers: Record<string, string> = {};
  for (const name of replayedHeaders) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = placeholders.toPlaceholder(value);
  }
  const text = placeholders.toPlaceholder(await response.text());
  return { status: response.status, headers, body: parseBody(text, headers["content-type"]) };
}

/** The bytes a recorded body is served as. */
export function bodyText(body: unknown): string {
  if (body === null || body === undefined) return "";
  return typeof body === "string" ? body : JSON.stringify(body);
}
