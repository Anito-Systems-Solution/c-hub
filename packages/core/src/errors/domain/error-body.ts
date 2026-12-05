import { ChubError } from "./chub-error.js";
import { errorRegistry } from "./error-registry.js";

export interface ErrorBody {
  error: { code: string; message: string; hint: string; correlation_id: string };
}

/** The body every error response carries. Anything but a ChubError becomes CHUB_E_INTERNAL, hiding its message. */
export function toErrorBody(err: unknown, correlationId: string): ErrorBody {
  if (err instanceof ChubError) {
    return { error: { code: err.code, message: err.message, hint: err.hint, correlation_id: correlationId } };
  }
  const { message, hint } = errorRegistry.CHUB_E_INTERNAL;
  return { error: { code: "CHUB_E_INTERNAL", message, hint, correlation_id: correlationId } };
}
