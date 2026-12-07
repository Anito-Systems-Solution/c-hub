import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { docker, dockerRun, TEST_SECRETS, useChub, waitFor, type Chub } from "../harness/index.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const version = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version;

type LogLine = Record<string, unknown>;
const withId = (lines: LogLine[], id: string | null) => lines.filter((line) => line.correlation_id === id);
const errorLines = (lines: LogLine[]) => lines.filter((line) => line.level === "error");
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

// This file stops its database (AC2), so it gets its own Postgres instead of the run's shared one.
const system = () => useChub({ ownPostgres: true });

function linesOf(chub: Chub, description: string, isDone: (log: LogLine[]) => boolean): Promise<LogLine[]> {
  return waitFor(description, () => chub.logs(), { until: isDone });
}

test("M0-05/AC1 Compose brings up a healthy server", async () => {
  const chub = await system();
  const response = await chub.request("/healthz");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", version, database: "ok" });
  const id = response.headers.get("x-chub-correlation-id");
  expect(id).toMatch(/^acc-/);

  const lines = await linesOf(chub, "the request's log line", (log) => withId(log, id).length > 0);
  expect(lines).toContainEqual(expect.objectContaining({ event: "server.started" }));
  expect(lines).toContainEqual(expect.objectContaining({ event: "db.migrated", migrations: shipped }));
  const [completed] = withId(lines, id);
  expect(completed).toMatchObject({ event: "http.request.completed", status: 200 });
  expect(typeof completed?.duration_ms).toBe("number");
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC4 Unknown routes never give a bare 500", async () => {
  const chub = await system();
  // Unknown non-API paths serve the web app's index.html (M0-07b), so an unknown API path stands for "unknown route".
  const response = await chub.request("/v1/no-such-route");
  const id = response.headers.get("x-chub-correlation-id");
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_NOT_FOUND", correlation_id: id } });
  const lines = await linesOf(chub, "the 404's log line", (log) => withId(log, id).length > 0);
  expect(withId(lines, id)).toEqual([expect.objectContaining({ event: "http.request.completed", status: 404 })]);
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC5 Migrations are forward-only and applied once", async () => {
  const chub = await system();
  await chub.restart();
  const migrated = (log: LogLine[]) => log.filter((line) => line.event === "db.migrated");
  const lines = await linesOf(chub, "the second db.migrated", (log) => migrated(log).length === 2);
  expect(migrated(lines)[1]).toMatchObject({ migrations: [] });
  expect(chub.db.query("select name from kysely_migration order by name")).toEqual(shipped.map((name) => ({ name })));
  expect(chub.db.query("select extname from pg_extension where extname in ('vector', 'pg_trgm') order by 1")).toEqual([
    { extname: "pg_trgm" },
    { extname: "vector" },
  ]);
});

/** A test image with one more migration than this branch. */
function buildNewerImage(base: string): string {
  const context = mkdtempSync(join(tmpdir(), "chub-ahead-"));
  writeFileSync(
    join(context, "0900_add_nullable_column.sql"),
    "CREATE TABLE rollback_probe (id integer);\nALTER TABLE rollback_probe ADD COLUMN note text;\n",
  );
  writeFileSync(
    join(context, "Dockerfile"),
    `FROM ${base}\nCOPY 0900_add_nullable_column.sql apps/server/migrations/\n`,
  );
  const tag = `chub-acceptance-ahead:${randomUUID().slice(0, 8)}`;
  docker(["build", "-q", "-t", tag, context]);
  return tag;
}

test("M0-05/AC7 An older version starts on a newer schema", async () => {
  const chub = await system();
  const branchImage = chub.image;
  const newer = buildNewerImage(branchImage);
  try {
    await chub.replaceImage(newer);
    await chub.replaceImage(branchImage);
  } finally {
    docker(["rmi", "-f", newer]);
  }
  expect((await chub.request("/healthz")).status).toBe(200);
  const lines = chub.logs();
  expect(lines).toContainEqual(
    expect.objectContaining({ level: "warn", event: "db.migrations_ahead", migrations: ["0900_add_nullable_column"] }),
  );
  expect(lines.filter((line) => line.event === "db.migrated")).toEqual([]);
  expect(errorLines(lines)).toEqual([]);
});

test("M0-05/AC2 The database being down gives a coded 503", async () => {
  const chub = await system();
  chub.stopDatabase();
  const response = await chub.request("/healthz");
  const id = response.headers.get("x-chub-correlation-id");
  expect(response.status).toBe(503);
  const body = (await response.json()) as { error: Record<string, string> };
  expect(Object.keys(body.error).sort()).toEqual(["code", "correlation_id", "hint", "message"]);
  expect(body.error).toMatchObject({ code: "CHUB_E_DB_UNAVAILABLE", correlation_id: id });
  const lines = await linesOf(chub, "the 503's log lines", (log) => withId(log, id).length > 1);
  expect(errorLines(withId(lines, id))).toEqual([
    expect.objectContaining({
      event: "healthz.database_unreachable",
      error: expect.objectContaining({ code: "CHUB_E_DB_UNAVAILABLE" }) as unknown,
    }),
  ]);
});

test("M0-05/AC3 An invalid configuration stops the server with a clear error", async () => {
  const { image } = await system();
  const env = ["CHUB_PORT=abc", "CHUB_PUBLIC_URL=http://localhost:8080", `CHUB_MASTER_KEY=${TEST_SECRETS.masterKey}`];
  const { status, output } = dockerRun([...env.flatMap((variable) => ["-e", variable]), image]);
  expect(status).toBe(1);
  expect(errorLines(jsonLines(output))).toEqual([
    expect.objectContaining({
      event: "config.invalid",
      error: expect.objectContaining({ code: "CHUB_E_CONFIG_INVALID" }) as unknown,
      details: {
        variables: [
          "DATABASE_URL",
          "CHUB_PORT",
          "CHUB_GITHUB_CLIENT_ID",
          "CHUB_GITHUB_CLIENT_SECRET",
          "CHUB_GITHUB_APP_ID",
          "CHUB_GITHUB_APP_PRIVATE_KEY",
          "CHUB_GITHUB_WEBHOOK_SECRET",
        ],
      },
    }),
  ]);
  expect(output).not.toContain(TEST_SECRETS.masterKey);
  expect(output).not.toContain("abc");
});
