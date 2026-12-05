import { ChubError } from "./chub-error.js";

export interface CauseFields {
  code: string;
  message: string;
}

export interface ErrorFields extends CauseFields {
  stack?: string;
  cause: CauseFields[];
}

// A cause chain longer than this is almost certainly a cycle the identity check missed.
const maxCauses = 10;

function codeOf(err: unknown): string {
  if (err instanceof ChubError) return err.code;
  const code: unknown = err instanceof Error ? (err as Error & { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : "CHUB_E_INTERNAL";
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Walks `err.cause` into a flat list, outermost first, stopping at a cycle or after `maxCauses`. */
export function causeChain(err: unknown): CauseFields[] {
  const seen = new Set<unknown>([err]);
  const chain: CauseFields[] = [];
  let current: unknown = err instanceof Error ? err.cause : undefined;
  while (current !== undefined && !seen.has(current) && chain.length < maxCauses) {
    seen.add(current);
    chain.push({ code: codeOf(current), message: describe(current) });
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

/** The `error.*` fields of a log line (verification.md §4). */
export function errorFields(err: unknown): ErrorFields {
  const fields: ErrorFields = { code: codeOf(err), message: describe(err), cause: causeChain(err) };
  if (err instanceof Error && err.stack !== undefined) fields.stack = err.stack;
  return fields;
}
