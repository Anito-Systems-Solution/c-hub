import { errorFields, type Logger } from "@chub/core";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** The database's tables, typed for Kysely. Each feature's migration adds its own tables here. */
type Tables = Record<string, never>;

export type Database = Kysely<Tables>;

const connectTimeoutMs = 2000;

/** One Kysely database on a `pg` pool. The pool never crashes the server when Postgres goes away; it logs instead. */
export function createDatabase(databaseUrl: string, logger: Logger): Database {
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: connectTimeoutMs });
  // An idle client losing its connection emits `error`; unhandled, that would kill the process.
  pool.on("error", (err) => {
    logger.warn("db.connection_lost", { error: errorFields(err) });
  });
  return new Kysely<Tables>({ dialect: new PostgresDialect({ pool }) });
}
