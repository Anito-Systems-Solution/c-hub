import { createLogger, type Logger } from "@chub/core";

/** A real logger whose JSON lines land in `lines` instead of stdout. */
export function captureLogger(): { logger: Logger; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  const write = (line: string): void => {
    lines.push(JSON.parse(line) as Record<string, unknown>);
  };
  return { logger: createLogger({ module: "server", feature: "server", destination: { write } }), lines };
}
