// The error format of verification.md §4: the message and code, then the correlation id and where the details are.
import { ChubError } from "@chub/core";
import { RemoteError } from "./server-client.js";

export interface PrintedError {
  lines: string[];
  code: string;
}

/** `~/…` for paths under the user's home, so the footer reads the same on every machine. */
export function tildePath(path: string, home: string | undefined): string {
  return home !== undefined && home !== "" && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** The lines to print for a failure. Server errors keep the server's code, hint and correlation id. */
export function describeError(err: unknown, context: { correlationId: string; logPath: string }): PrintedError {
  let code = "CHUB_E_INTERNAL";
  let message = "Something went wrong inside chub.";
  let hint: string | undefined;
  let correlationId = context.correlationId;
  if (err instanceof RemoteError) {
    ({ code, message, hint } = err);
    correlationId = err.correlationId ?? correlationId;
  } else if (err instanceof ChubError) {
    ({ code, message } = err);
  }
  const lines = [`✖ ${message}   [${code}]`];
  if (hint !== undefined && hint !== "") lines.push(`  ${hint}`);
  lines.push(`  Correlation id ${correlationId} · details in ${context.logPath}`);
  return { lines, code };
}
