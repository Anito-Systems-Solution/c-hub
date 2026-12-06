// How a request is recorded and matched in replay (M0-14): method, path, sorted query and a hash of the
// normalised body. Headers are never matched, and secret-named values are blanked first, so a request replays
// although its tokens and client secret differ from the recording's.
import { createHash } from "node:crypto";
import { stableJson, type RecordedRequest } from "./cassette.js";

/** Keys whose values are secrets wherever they appear: JSON bodies, form bodies and query strings. */
export const secretKeys: ReadonlySet<string> = new Set([
  "token",
  "access_token",
  "refresh_token",
  "client_secret",
  // Not a secret, but it differs between the test App (record) and replay, like the secret beside it.
  "client_id",
  "code",
]);

const blank = "<secret>";

function sortedQuery(params: URLSearchParams): string {
  const pairs = [...params].sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return new URLSearchParams(pairs).toString();
}

function blankedQuery(query: string): string {
  const params = new URLSearchParams(query);
  for (const key of new Set(params.keys())) if (secretKeys.has(key)) params.set(key, blank);
  return sortedQuery(params);
}

/** Parses a body as JSON or a form when its content type says so, and keeps anything else as text. */
export function parseBody(text: string, contentType = ""): unknown {
  if (text === "") return null;
  if (contentType.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  return contentType.includes("json") ? (JSON.parse(text) as unknown) : text;
}

function blanked(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(blanked);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, secretKeys.has(key) ? blank : blanked(inner)]),
  );
}

function bodyHash(body: unknown): string | null {
  if (body === null) return null;
  return createHash("sha256")
    .update(stableJson(blanked(body), 0))
    .digest("hex");
}

export interface IncomingRequest {
  method: string;
  url: URL;
  body: string;
  contentType?: string | undefined;
}

/** The cassette form of a request as the client sent it (placeholders, not real names). */
export function describeRequest({ method, url, body, contentType }: IncomingRequest): RecordedRequest {
  const parsed = parseBody(body, contentType);
  const recorded: RecordedRequest = {
    method,
    path: url.pathname,
    query: sortedQuery(url.searchParams),
    body_hash: bodyHash(parsed),
  };
  if (parsed !== null) recorded.body = parsed;
  return recorded;
}

export function isSameRequest(recorded: RecordedRequest, incoming: RecordedRequest): boolean {
  return (
    recorded.method === incoming.method &&
    recorded.path === incoming.path &&
    blankedQuery(recorded.query) === blankedQuery(incoming.query) &&
    recorded.body_hash === incoming.body_hash
  );
}

/** What a mismatch reports about a request: enough to see which call it was, never its body. */
export function summaryOf(request: RecordedRequest): { method: string; path: string; query: string } {
  return { method: request.method, path: request.path, query: request.query };
}

/** `GET /repos/sandbox-owner/sandbox-repo/issues?state=open`. */
export function requestLine(request: RecordedRequest): string {
  return `${request.method} ${request.path}${request.query ? `?${request.query}` : ""}`;
}
