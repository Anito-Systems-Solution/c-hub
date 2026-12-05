import { type ChubErrorCode, errorRegistry } from "./error-registry.js";

export interface ChubErrorOptions {
  message?: string;
  hint?: string;
  cause?: unknown;
  details?: Readonly<Record<string, unknown>>;
}

/** A typed error with a stable `CHUB_E_*` code, a plain message and what to do next. */
export class ChubError extends Error {
  readonly code: ChubErrorCode;
  readonly hint: string;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: ChubErrorCode, options: ChubErrorOptions = {}) {
    const entry = errorRegistry[code];
    super(options.message ?? entry.message, { cause: options.cause });
    this.name = "ChubError";
    this.code = code;
    this.hint = options.hint ?? entry.hint;
    this.details = options.details;
  }
}
