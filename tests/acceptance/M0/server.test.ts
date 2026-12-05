import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  baseUrl,
  compose,
  docker,
  dockerRun,
  errorLines,
  image,
  network,
  psql,
  serverLog,
  waitFor,
} from "./compose-fixture.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const correlationId = "01JHTESTCORR00000000000000";
const version = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version;
const masterKey = Buffer.alloc(32, 9).toString("base64");
const slow = { timeout: 180_000 };

function get(path: string, id = correlationId): Promise<Response> {
  // No keep-alive: a pooled socket would outlive the server container restarted between scenarios.
  return fetch(`${baseUrl}${path}`, { headers: { "x-chub-correlation-id": id, connection: "close" } });
}

const withId = (lines: Record<string, unknown>[], id: string) => lines.filter((line) => line.correlation_id === id);

beforeAll(() => {
  compose(["down", "-v"]);
  compose(["build", "server"]);
}, 600_000);

afterAll(() => {
  docker(["rm", "-f", "chub-ahead"]);
  compose(["down", "-v"]);
}, 120_000);

test("M0-05/AC1 Compose brings up a healthy server", slow, async () => {
  compose(["up", "-d", "--wait"]);
  const response = await get("/healthz");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", version, database: "ok" });
  expect(response.headers.get("x-chub-correlation-id")).toBe(correlationId);

  const lines = await waitFor("the request's log line", serverLog, (log) => withId(log, correlationId).length > 0);
  expect(lines).toContainEqual(expect.objectContaining({ event: "server.started" }));
  expect(lines).toContainEqual(
    expect.objectContaining({ event: "db.migrated", migrations: ["0001_enable_extensions"] }),
  );
  const [completed] = withId(lines, correlationId);
  expect(completed).toMatchObject({ event: "http.request.completed", status: 200 });
  expect(typeof completed?.duration_ms).toBe("number");
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC4 Unknown routes never give a bare 500", slow, async () => {
  const id = "01JHTESTCORR00000000000404";
  const response = await get("/no-such-route", id);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_NOT_FOUND", correlation_id: id } });
  const lines = await waitFor("the 404's log line", serverLog, (log) => withId(log, id).length > 0);
  expect(withId(lines, id)).toEqual([expect.objectContaining({ event: "http.request.completed", status: 404 })]);
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC5 Migrations are forward-only and applied once", slow, async () => {
  compose(["restart", "server"]);
  compose(["up", "-d", "--wait"]);
  const migrated = (log: Record<string, unknown>[]) => log.filter((line) => line.event === "db.migrated");
  const lines = await waitFor("the second db.migrated", serverLog, (log) => migrated(log).length === 2);
  expect(migrated(lines)[1]).toMatchObject({ migrations: [] });
  expect(psql("select name from kysely_migration")).toEqual(["0001_enable_extensions"]);
  expect(psql("select extname from pg_extension where extname in ('vector', 'pg_trgm') order by 1")).toEqual([
    "pg_trgm",
    "vector",
  ]);
});

test("M0-05/AC2 The database being down gives a coded 503", slow, async () => {
  const id = "01JHTESTCORR00000000000503";
  compose(["stop", "postgres"]);
  const response = await get("/healthz", id);
  expect(response.status).toBe(503);
  const body = (await response.json()) as { error: Record<string, string> };
  expect(Object.keys(body.error).sort()).toEqual(["code", "correlation_id", "hint", "message"]);
  expect(body.error).toMatchObject({ code: "CHUB_E_DB_UNAVAILABLE", correlation_id: id });
  const lines = await waitFor("the 503's log lines", serverLog, (log) => withId(log, id).length > 1);
  expect(errorLines(withId(lines, id))).toEqual([
    expect.objectContaining({
      event: "healthz.database_unreachable",
      error: expect.objectContaining({ code: "CHUB_E_DB_UNAVAILABLE" }) as unknown,
    }),
  ]);
});

/** Migrates the database with a test image that has one more migration than this branch, then removes it. */
async function migrateWithNewerImage(): Promise<void> {
  const context = mkdtempSync(join(tmpdir(), "chub-ahead-"));
  writeFileSync(
    join(context, "0900_add_nullable_column.sql"),
    "CREATE TABLE rollback_probe (id integer);\nALTER TABLE rollback_probe ADD COLUMN note text;\n",
  );
  writeFileSync(
    join(context, "Dockerfile"),
    `FROM ${image}\nCOPY 0900_add_nullable_column.sql apps/server/migrations/\n`,
  );
  docker(["build", "-q", "-t", "chub-server:ahead", context]);
  const env = ["-e", "DATABASE_URL=postgres://chub:chub@postgres:5432/chub", "-e", "CHUB_PUBLIC_URL=http://x"];
  docker([
    "run",
    "-d",
    "--name",
    "chub-ahead",
    "--network",
    network,
    ...env,
    "-e",
    `CHUB_MASTER_KEY=${masterKey}`,
    "chub-server:ahead",
  ]);
  await waitFor(
    "the newer image to migrate",
    () => serverLog("chub-ahead"),
    (log) => log.some((line) => line.event === "server.started"),
  );
  docker(["rm", "-f", "chub-ahead"]);
}

test("M0-05/AC7 An older version starts on a newer schema", slow, async () => {
  compose(["down", "-v"]);
  compose(["up", "-d", "--wait", "postgres"]);
  await migrateWithNewerImage();
  compose(["up", "-d", "--wait"]);
  expect((await get("/healthz")).status).toBe(200);
  const lines = serverLog();
  expect(lines).toContainEqual(
    expect.objectContaining({ level: "warn", event: "db.migrations_ahead", migrations: ["0900_add_nullable_column"] }),
  );
  expect(lines.filter((line) => line.event === "db.migrated")).toEqual([]);
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC3 An invalid configuration stops the server with a clear error", slow, () => {
  const env = [
    "-e",
    "CHUB_PORT=abc",
    "-e",
    "CHUB_PUBLIC_URL=http://localhost:8080",
    "-e",
    `CHUB_MASTER_KEY=${masterKey}`,
  ];
  const { status, output } = dockerRun([...env, image]);
  expect(status).toBe(1);
  expect(errorLines(jsonLines(output))).toEqual([
    expect.objectContaining({
      event: "config.invalid",
      error: expect.objectContaining({ code: "CHUB_E_CONFIG_INVALID" }) as unknown,
      details: { variables: ["DATABASE_URL", "CHUB_PORT"] },
    }),
  ]);
  expect(output).not.toContain(masterKey);
  expect(output).not.toContain("abc");
});
