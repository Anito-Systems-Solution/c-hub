// Regression for #196: the server validated CHUB_LOG_LEVEL but always logged at debug.
import { expect, test } from "vitest";
import { useChub, waitFor } from "../harness/index.js";

test("#196 CHUB_LOG_LEVEL=warn keeps info lines out of the server log", async () => {
  // Its own Postgres, so the scenario can stop it and make the server log an error.
  const chub = await useChub({ ownPostgres: true, env: { CHUB_LOG_LEVEL: "warn" } });
  expect((await chub.request("/healthz")).status).toBe(200);
  chub.stopDatabase();
  const response = await chub.request("/healthz");
  const id = response.headers.get("x-chub-correlation-id");
  expect(response.status).toBe(503);

  const lines = await waitFor("the 503's error line", () => chub.logs(), {
    until: (log) => log.some((line) => line.correlation_id === id && line.level === "error"),
  });
  expect(lines.filter((line) => line.level === "info" || line.level === "debug")).toEqual([]);
  expect(lines).toContainEqual(expect.objectContaining({ level: "error", event: "healthz.database_unreachable" }));
});
