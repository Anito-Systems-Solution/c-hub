import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { expect, test } from "vitest";
import { migrateToLatest } from "../../src/shared/sql-migrator.pg.js";
import { migrationsFolder, useFreshDatabase } from "../fixtures/database.js";
import { captureLogger } from "../fixtures/log-capture.js";

const database = useFreshDatabase({ migrate: false });
const shipped = [
  "0001_enable_extensions",
  "0002_create_people",
  "0003_create_sessions",
  "0004_create_webhook_deliveries",
  "0005_create_workspaces",
  "0006_create_projects",
  "0007_create_repo_access_cache",
  "0008_create_device_authorizations",
  "0009_create_cli_tokens",
];

async function migrationNames(): Promise<string[]> {
  const { rows } = await sql<{ name: string }>`select name from kysely_migration order by name`.execute(database().db);
  return rows.map((row) => row.name);
}

// One test, because each step builds on the database the previous one left.
test("migrations are applied once, and a newer schema is left alone", async () => {
  const first = captureLogger();
  await migrateToLatest(database().db, migrationsFolder, first.logger);
  expect(first.lines).toContainEqual(expect.objectContaining({ event: "db.migrated", migrations: shipped }));
  const { rows } = await sql<{ extname: string }>`select extname from pg_extension order by extname`.execute(
    database().db,
  );
  expect(rows.map((row) => row.extname)).toEqual(expect.arrayContaining(["pg_trgm", "vector"]));

  const again = captureLogger();
  await migrateToLatest(database().db, migrationsFolder, again.logger);
  expect(again.lines).toContainEqual(expect.objectContaining({ event: "db.migrated", migrations: [] }));
  expect(await migrationNames()).toEqual(shipped);

  const newer = mkdtempSync(join(tmpdir(), "chub-migrations-"));
  cpSync(migrationsFolder, newer, { recursive: true });
  writeFileSync(join(newer, "0900_add_probe_table.sql"), "CREATE TABLE probe (note text);\n");
  await migrateToLatest(database().db, newer, captureLogger().logger);

  const older = captureLogger();
  await migrateToLatest(database().db, migrationsFolder, older.logger);
  expect(older.lines).toEqual([
    expect.objectContaining({ level: "warn", event: "db.migrations_ahead", migrations: ["0900_add_probe_table"] }),
  ]);
  expect(await migrationNames()).toEqual([...shipped, "0900_add_probe_table"]);
});
