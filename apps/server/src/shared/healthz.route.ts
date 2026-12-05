import { ChubError, type Logger, toErrorBody } from "@chub/core";
import { sql } from "kysely";
import { type Database } from "./database.pg.js";
import { type RouteRegistration } from "./http-server.js";

export interface HealthzOptions {
  db: Database;
  logger: Logger;
  /** The running release, from the root package.json. */
  version: string;
}

/** `GET /healthz`: 200 when the server can reach its database, otherwise a coded 503 CHUB_E_DB_UNAVAILABLE. */
export function healthzRoute(options: HealthzOptions): RouteRegistration {
  const { db, logger, version } = options;
  return (server) => {
    server.get("/healthz", async (request, reply) => {
      try {
        await sql`select 1`.execute(db);
      } catch (cause) {
        const error = new ChubError("CHUB_E_DB_UNAVAILABLE", { cause });
        logger.error("healthz.database_unreachable", error, { correlation_id: request.id });
        return reply.code(503).send(toErrorBody(error, request.id));
      }
      return { status: "ok", version, database: "ok" };
    });
  };
}
