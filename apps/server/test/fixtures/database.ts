// The per-file database harness (verification.md §3). Vitest runs the default export once as global setup; each
// test file calls `useFreshDatabase()` to get its own `chub_test_<random>` database, migrated, dropped afterwards.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createLogger, type Logger } from "@chub/core";
import { sql } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { createDatabase, type Database } from "../../src/shared/database.pg.js";
import { migrateToLatest } from "../../src/shared/sql-migrator.pg.js";

export const migrationsFolder = fileURLToPath(new URL("../../migrations/", import.meta.url));

function adminUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url === undefined) throw new Error("Set DATABASE_URL to a Postgres 16 server with pgvector to run these tests.");
  return url;
}

function quietLogger(): Logger {
  return createLogger({ module: "test", feature: "test", destination: { write: () => undefined } });
}

async function onAdmin(statement: (db: Database) => Promise<unknown>): Promise<void> {
  const admin = createDatabase(adminUrl(), quietLogger());
  try {
    await statement(admin);
  } finally {
    await admin.destroy();
  }
}

/** Global setup: fail fast, once, when Postgres isn't reachable. */
export default async function setup(): Promise<void> {
  await onAdmin((db) => sql`select 1`.execute(db));
}

/** A fresh, empty database for this test file; `migrate` false leaves it unmigrated. */
export function useFreshDatabase(
  options: { migrate: boolean } = { migrate: true },
): () => { db: Database; url: string } {
  const name = `chub_test_${randomBytes(6).toString("hex")}`;
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  let db: Database | undefined;
  beforeAll(async () => {
    await onAdmin((admin) => sql`create database ${sql.id(name)}`.execute(admin));
    db = createDatabase(url.href, quietLogger());
    if (options.migrate) await migrateToLatest(db, migrationsFolder, quietLogger());
  });
  afterAll(async () => {
    await db?.destroy();
    await onAdmin((admin) => sql`drop database if exists ${sql.id(name)}`.execute(admin));
  });
  return () => {
    if (db === undefined) throw new Error("useFreshDatabase() is only ready inside a test.");
    return { db, url: url.href };
  };
}
