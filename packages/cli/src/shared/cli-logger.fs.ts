// The `.fs` role suffix: JSON lines in `<home>/logs/YYYY-MM-DD.jsonl`, files older than 14 days deleted at start.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createLogger, type Logger } from "@chub/core";
import { pino } from "pino";

const LOG_RETENTION_DAYS = 14;
const dayPattern = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

/** The log file's date, `YYYY-MM-DD` in UTC. */
function logDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** The names among `files` that hold lines older than `retentionDays` days before `now`. */
export function expiredLogs(files: readonly string[], now: Date, retentionDays = LOG_RETENTION_DAYS): string[] {
  const cutoff = logDate(new Date(now.getTime() - retentionDays * 86_400_000));
  return files.filter((name) => {
    const day = dayPattern.exec(name)?.[1];
    return day !== undefined && day < cutoff;
  });
}

export interface CliLogger {
  logger: Logger;
  /** The day's log file, for the error footer. */
  path: string;
}

export function openCliLogger(options: { home: string; command: string; now?: Date }): CliLogger {
  const now = options.now ?? new Date();
  const folder = join(options.home, "logs");
  mkdirSync(folder, { recursive: true });
  for (const name of expiredLogs(readdirSync(folder), now)) rmSync(join(folder, name), { force: true });
  const path = join(folder, `${logDate(now)}.jsonl`);
  const destination = pino.destination({ dest: path, sync: true, mode: 0o600 });
  return { logger: createLogger({ module: "cli", feature: options.command, destination }), path };
}
