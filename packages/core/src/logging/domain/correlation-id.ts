import { ulid } from "ulid";

/** The header that carries one action's correlation id from the CLI through the server (verification.md §4). */
export const CORRELATION_ID_HEADER = "x-chub-correlation-id";

/** A new correlation id: a ULID, or whatever the injected generator returns (tests pass a fixed one). */
export function newCorrelationId(generateId: () => string = ulid): string {
  return generateId();
}
