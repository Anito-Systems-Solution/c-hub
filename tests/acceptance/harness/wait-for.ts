import { setTimeout as delay } from "node:timers/promises";

export interface WaitOptions<T> {
  /** How long to keep checking. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** When the checked value counts as done. Defaults to "truthy". */
  until?: (value: T) => boolean;
}

const pollIntervalMs = 100;
const observedLimit = 500;

function describeValue(value: unknown): string {
  const text = value === undefined ? "undefined" : JSON.stringify(value);
  return text.length > observedLimit ? `${text.slice(0, observedLimit)}…` : text;
}

/**
 * Polls `check` until `until` holds, so scenarios never sleep (verification.md §3). On timeout it throws
 * `waited <ms>ms for: <description>` with the last value `check` returned, or the last error it threw.
 */
export async function waitFor<T>(
  description: string,
  check: () => T | Promise<T>,
  options: WaitOptions<T> = {},
): Promise<T> {
  const { timeoutMs = 30_000, until = Boolean } = options;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // A failing check is an observation, not the end of the wait: it goes into the timeout message.
    const outcome = await Promise.resolve()
      .then(check)
      .then(
        (value) =>
          until(value) ? { isDone: true as const, value } : { isDone: false as const, observed: describeValue(value) },
        (error: unknown) => ({
          isDone: false as const,
          observed: `error: ${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    if (outcome.isDone) return outcome.value;
    if (Date.now() >= deadline) {
      throw new Error(`waited ${String(timeoutMs)}ms for: ${description} (last observed: ${outcome.observed})`);
    }
    await delay(pollIntervalMs);
  }
}
