// M0-12/AC5: exactly the first two catches are silent.
declare const logger: { error(event: string, err: unknown): void };
declare class ChubError extends Error {
  constructor(code: string, options: { cause: unknown });
}

export function empty(work: () => void): void {
  try {
    work();
  } catch {}
}

export function onlyAssigns(work: () => void): unknown {
  let failure: unknown;
  try {
    work();
  } catch (err) {
    failure = err;
  }
  return failure;
}

export function logs(work: () => void): void {
  try {
    work();
  } catch (err) {
    logger.error("work.failed", err);
  }
}

export function rethrowsWithCause(work: () => void): void {
  try {
    work();
  } catch (err) {
    throw new ChubError("CHUB_E_INTERNAL", { cause: err });
  }
}
