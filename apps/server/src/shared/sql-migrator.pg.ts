import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ChubError, type Logger } from "@chub/core";
import { sql } from "kysely";
import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import { type Database } from "./database.pg.js";

const migrationTable = "kysely_migration";

/** Reads `NNNN_verb_object.sql` files; each runs as one plain-SQL forward-only migration (no down step). */
class SqlFileMigrationProvider implements MigrationProvider {
  constructor(private readonly folder: string) {}

  async getMigrations(): Promise<Record<string, Migration>> {
    const files = (await readdir(this.folder)).filter((file) => file.endsWith(".sql")).sort();
    const migrations: Record<string, Migration> = {};
    for (const file of files) {
      const text = await readFile(join(this.folder, file), "utf8");
      migrations[file.slice(0, -".sql".length)] = {
        up: async (db) => {
          await sql.raw(text).execute(db);
        },
      };
    }
    return migrations;
  }
}

async function appliedNames(db: Database): Promise<string[]> {
  const table = await sql<{ found: boolean }>`select to_regclass(${migrationTable}) is not null as found`.execute(db);
  if (table.rows[0]?.found !== true) return [];
  const { rows } = await sql<{ name: string }>`select name from ${sql.table(migrationTable)}`.execute(db);
  return rows.map((row) => row.name);
}

/**
 * Applies every migration in `folder` not yet applied, and logs `db.migrated`. A database migrated by a newer
 * release (rollback, ADR 0013) is left alone: it logs `db.migrations_ahead` and applies nothing, because the
 * expand/contract rule means this release still runs on that schema.
 */
export async function migrateToLatest(db: Database, folder: string, logger: Logger): Promise<void> {
  const provider = new SqlFileMigrationProvider(folder);
  const known = new Set(Object.keys(await provider.getMigrations()));
  const ahead = (await appliedNames(db)).filter((name) => !known.has(name));
  if (ahead.length > 0) {
    logger.warn("db.migrations_ahead", { migrations: ahead });
    return;
  }
  const { error, results = [] } = await new Migrator({
    db,
    provider,
    migrationTableName: migrationTable,
  }).migrateToLatest();
  if (error !== undefined) {
    throw new ChubError("CHUB_E_INTERNAL", { message: "A database migration failed.", cause: error });
  }
  logger.info("db.migrated", { migrations: results.map((result) => result.migrationName) });
}
