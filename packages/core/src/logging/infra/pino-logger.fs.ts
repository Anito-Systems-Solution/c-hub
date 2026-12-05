// The `.fs` role suffix: pino writes to a file descriptor (stdout by default) through sonic-boom.
import { type DestinationStream, pino } from "pino";
import { errorFields } from "../../errors/index.js";
import { type LogFields, redactFields } from "../domain/log-fields.js";

/** The levels a logger writes, lowest first; the server's CHUB_LOG_LEVEL accepts exactly these. */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface LoggerOptions {
  module: string;
  feature?: string;
  /** The lowest level written; lines below it are dropped. `info` when absent. */
  level?: LogLevel;
  /** Where JSON lines go; stdout when absent. */
  destination?: DestinationStream;
}

/** One structured logger: JSON lines with `time`, `level`, `module`, `feature`, `event` and the bound fields. */
export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, err: unknown, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

function boundLogger(base: pino.Logger, bound: LogFields): Logger {
  const write = (level: LogLevel, event: string, fields: LogFields = {}): void => {
    base[level](redactFields({ ...bound, ...fields, event }));
  };
  return {
    debug: (event, fields) => {
      write("debug", event, fields);
    },
    info: (event, fields) => {
      write("info", event, fields);
    },
    warn: (event, fields) => {
      write("warn", event, fields);
    },
    error: (event, err, fields) => {
      write("error", event, { ...fields, error: errorFields(err) });
    },
    child: (fields) => boundLogger(base, { ...bound, ...fields }),
  };
}

export function createLogger(options: LoggerOptions): Logger {
  const base = pino(
    {
      base: null,
      level: options.level ?? "info",
      timestamp: () => `,"time":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }) },
    },
    options.destination ?? pino.destination({ dest: 1, sync: true }),
  );
  const bound: LogFields = { module: options.module };
  if (options.feature !== undefined) bound.feature = options.feature;
  return boundLogger(base, bound);
}
