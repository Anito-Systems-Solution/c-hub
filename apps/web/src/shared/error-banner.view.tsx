import type { FailureReport } from "./api";

/** A failure as a person reports it (verification.md §4): message and code, then the correlation id. */
export function ErrorBanner({ error }: { error: FailureReport }) {
  return (
    <div role="alert">
      <p>
        ✖ {error.message}
        {error.hint !== undefined ? ` ${error.hint}` : ""} [{error.code}]
      </p>
      <p>Correlation id {error.correlationId}</p>
    </div>
  );
}
