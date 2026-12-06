// Every call to chub's API goes through here: a new correlation id per call, and failures turned into what a person
// needs to report them (verification.md §4): the message, the CHUB_E_* code and the correlation id.
import { ulid } from "ulid";

const correlationIdHeader = "x-chub-correlation-id";

/** A failed call, as the error banner shows it so a person can report it. */
export interface FailureReport {
  message: string;
  hint?: string;
  /** The `CHUB_E_*` code, or what stands in for one when chub's answer had none. */
  code: string;
  correlationId: string;
}

class ApiCallError extends Error {
  constructor(
    readonly report: FailureReport,
    options?: ErrorOptions,
  ) {
    super(`${report.message} [${report.code}]`, options);
    this.name = "ApiCallError";
  }
}

/**
 * A report for an answer without chub's coded error body. There is no `CHUB_E_*` code to show, so the HTTP status
 * stands in for it.
 */
function statusReport(status: number, problem: string, correlationId: string): FailureReport {
  return { message: `chub answered HTTP ${String(status)} ${problem}.`, code: `HTTP ${String(status)}`, correlationId };
}

/** One failed answer: its status, its parsed JSON body (if it had one) and its correlation id (or the one sent). */
export interface FailedAnswer {
  status: number;
  body: unknown;
  correlationId: string;
}

function errorFieldOf(body: unknown): Record<string, unknown> | undefined {
  const error: unknown = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  return typeof error === "object" && error !== null ? (error as Record<string, unknown>) : undefined;
}

const textOf = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** chub's coded error body (`{ error: { code, message, hint, correlation_id } }`), or a stand-in built from the status. */
export function toFailureReport(answer: FailedAnswer): FailureReport {
  const error = errorFieldOf(answer.body);
  const code = textOf(error?.code);
  if (code === undefined) return statusReport(answer.status, "without an error code", answer.correlationId);
  const report: FailureReport = {
    message: textOf(error?.message) ?? `chub answered HTTP ${String(answer.status)}.`,
    code,
    correlationId: answer.correlationId,
  };
  const hint = textOf(error?.hint);
  if (hint !== undefined) report.hint = hint;
  return report;
}

async function send(path: string, init: RequestInit, correlationId: string): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(correlationIdHeader, correlationId);
  try {
    return await fetch(path, { ...init, headers, credentials: "same-origin" });
  } catch (cause) {
    const message = "Couldn't reach chub. Check your connection and try again.";
    throw new ApiCallError({ message, code: "no answer", correlationId }, { cause });
  }
}

/** A failed answer's JSON body, or undefined when it isn't JSON (a proxy's HTML page, an empty body). */
async function jsonBodyOf(response: Response, correlationId: string): Promise<unknown> {
  if (!(response.headers.get("content-type") ?? "").includes("application/json")) return undefined;
  try {
    return (await response.json()) as unknown;
  } catch (cause) {
    throw new ApiCallError(statusReport(response.status, "with a broken JSON body", correlationId), { cause });
  }
}

/**
 * Calls chub's API at `path`. Answers that are ok, or whose status is in `expected`, are returned; any other answer
 * throws an ApiCallError carrying the code and correlation id.
 */
export async function callApi(
  path: string,
  init: RequestInit = {},
  expected: readonly number[] = [],
): Promise<Response> {
  const sentId = ulid();
  const response = await send(path, init, sentId);
  if (response.ok || expected.includes(response.status)) return response;
  const correlationId = response.headers.get(correlationIdHeader) ?? sentId;
  const body = await jsonBodyOf(response, correlationId);
  throw new ApiCallError(toFailureReport({ status: response.status, body, correlationId }));
}

/** What the error banner shows for anything a call threw. */
export function describeFailure(err: unknown): FailureReport {
  if (err instanceof ApiCallError) return err.report;
  const message = err instanceof Error ? err.message : String(err);
  return { message: `Something went wrong in the page: ${message}`, code: "no code", correlationId: "none" };
}
