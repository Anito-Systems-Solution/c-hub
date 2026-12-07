import { errorFields, type Logger } from "@chub/core";
import { type ColumnType, type Generated, Kysely, PostgresDialect, type Transaction } from "kysely";
import pg from "pg";

/** The database's tables, typed for Kysely. Each feature's migration adds its own tables here. */
interface Tables {
  people: {
    id: Generated<string>;
    // bigint comes back from pg as a string.
    github_user_id: ColumnType<string, number, number>;
    login: string;
    name: string | null;
    avatar_url: string;
    created_at: Generated<Date>;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  sign_in_sessions: {
    id_hash: string;
    person_id: string;
    created_at: Date;
    last_seen_at: Date;
  };
  device_authorizations: {
    device_code_hash: string;
    user_code: string;
    machine_name: string;
    status: string;
    person_id: string | null;
    interval_seconds: number;
    created_at: Date;
    expires_at: Date;
    last_polled_at: Date | null;
    decided_at: Date | null;
  };
  cli_tokens: {
    id: Generated<string>;
    token_hash: string;
    person_id: string;
    machine_name: string;
    created_at: Date;
    last_used_at: Date;
  };
  webhook_deliveries: {
    delivery_id: string;
    event: string;
    processed_at: Generated<Date>;
  };
  workspaces: {
    id: Generated<string>;
    github_account_id: ColumnType<string, number, number>;
    github_login: string;
    account_type: string;
    installation_id: ColumnType<string, number, number>;
    status: string;
    created_at: Generated<Date>;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
  repo_access_cache: {
    person_id: string;
    project_id: string;
    level: string;
    checked_at: Date;
  };
  projects: {
    id: Generated<string>;
    workspace_id: string;
    github_repo_id: ColumnType<string, number, number>;
    remote: string;
    default_branch: string | null;
    is_private: boolean;
    status: string;
    created_at: Generated<Date>;
    updated_at: ColumnType<Date, Date | undefined, Date>;
  };
}

export type Database = Kysely<Tables>;
/** A Database, or a transaction on it, for code that runs either way. */
export type Executor = Database | Transaction<Tables>;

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
