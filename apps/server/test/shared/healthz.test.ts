import { CORRELATION_ID_HEADER, createLogger } from "@chub/core";
import { expect, test } from "vitest";
import { createDatabase } from "../../src/shared/database.pg.js";
import { healthzRoute } from "../../src/shared/healthz.route.js";
import { createHttpServer, type RouteRegistration } from "../../src/shared/http-server.js";
import { useFreshDatabase } from "../fixtures/database.js";
import { captureLogger } from "../fixtures/log-capture.js";

const database = useFreshDatabase();
const correlationId = "01JHTESTCORR00000000000000";

function serverWith(routes: (logger: ReturnType<typeof captureLogger>["logger"]) => RouteRegistration[]) {
  const { logger, lines } = captureLogger();
  let tick = 0;
  const server = createHttpServer({ logger, now: () => (tick += 5), routes: routes(logger) });
  return { server, lines };
}

const errorLines = (lines: Record<string, unknown>[]) => lines.filter((line) => line.level === "error");

test("answers ok with the version and echoes the correlation id", async () => {
  const { server, lines } = serverWith((logger) => [healthzRoute({ db: database().db, logger, version: "1.2.3" })]);
  const response = await server.inject({ url: "/healthz", headers: { [CORRELATION_ID_HEADER]: correlationId } });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok", version: "1.2.3", database: "ok" });
  expect(response.headers[CORRELATION_ID_HEADER]).toBe(correlationId);
  expect(lines).toContainEqual(
    expect.objectContaining({
      event: "http.request.completed",
      status: 200,
      duration_ms: 5,
      correlation_id: correlationId,
    }),
  );
  expect(errorLines(lines)).toEqual([]);
});

test("creates a correlation id when the request has none", async () => {
  const { server } = serverWith((logger) => [healthzRoute({ db: database().db, logger, version: "1.2.3" })]);
  const response = await server.inject({ url: "/healthz" });
  expect(response.headers[CORRELATION_ID_HEADER]).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
});

test("answers a coded 503 when the database is unreachable", async () => {
  const unreachable = createDatabase("postgres://chub@127.0.0.1:1/chub", createLogger({ module: "test" }));
  const { server, lines } = serverWith((logger) => [healthzRoute({ db: unreachable, logger, version: "1.2.3" })]);
  const response = await server.inject({ url: "/healthz", headers: { [CORRELATION_ID_HEADER]: correlationId } });
  await unreachable.destroy();
  expect(response.statusCode).toBe(503);
  const body = response.json<{ error: Record<string, string> }>();
  expect(Object.keys(body.error).sort()).toEqual(["code", "correlation_id", "hint", "message"]);
  expect(body.error).toMatchObject({ code: "CHUB_E_DB_UNAVAILABLE", correlation_id: correlationId });
  expect(errorLines(lines)).toEqual([
    expect.objectContaining({
      event: "healthz.database_unreachable",
      error: expect.objectContaining({ code: "CHUB_E_DB_UNAVAILABLE" }) as unknown,
      correlation_id: correlationId,
    }),
  ]);
});

test("an unknown route answers 404 CHUB_E_NOT_FOUND without an error line", async () => {
  const { server, lines } = serverWith(() => []);
  const response = await server.inject({
    url: "/no-such-route",
    headers: { [CORRELATION_ID_HEADER]: correlationId },
  });
  expect(response.statusCode).toBe(404);
  expect(response.json()).toMatchObject({ error: { code: "CHUB_E_NOT_FOUND", correlation_id: correlationId } });
  expect(lines).toContainEqual(expect.objectContaining({ event: "http.request.completed", status: 404 }));
  expect(errorLines(lines)).toEqual([]);
});

test("a thrown error answers 500 CHUB_E_INTERNAL, hides its message and logs it", async () => {
  const { server, lines } = serverWith(() => [
    (app) => {
      app.get("/boom", () => {
        throw new Error("secret detail");
      });
    },
  ]);
  const response = await server.inject({ url: "/boom", headers: { [CORRELATION_ID_HEADER]: correlationId } });
  expect(response.statusCode).toBe(500);
  expect(response.json()).toMatchObject({ error: { code: "CHUB_E_INTERNAL", correlation_id: correlationId } });
  expect(response.body).not.toContain("secret detail");
  expect(errorLines(lines)).toEqual([
    expect.objectContaining({ event: "http.request.failed", correlation_id: correlationId }),
  ]);
});

test("a malformed JSON body answers 400 CHUB_E_VALIDATION", async () => {
  const { server } = serverWith(() => [
    (app) => {
      app.post("/echo", (request) => request.body);
    },
  ]);
  const response = await server.inject({
    method: "POST",
    url: "/echo",
    headers: { "content-type": "application/json" },
    payload: "{",
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ error: { code: "CHUB_E_VALIDATION" } });
});

test("the request log line blanks the OAuth code and state in the query", async () => {
  const { server, lines } = serverWith(() => []);
  await server.inject({ url: "/auth/github/callback?code=abc123&state=xyz789&keep=yes" });
  const completed = lines.find((line) => line.event === "http.request.completed");
  expect(completed?.path).toBe("/auth/github/callback?code=%5Bredacted%5D&state=%5Bredacted%5D&keep=yes");
  expect(JSON.stringify(lines)).not.toMatch(/abc123|xyz789/);
});
