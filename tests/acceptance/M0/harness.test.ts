import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { useChub, waitFor } from "../harness/index.js";
import { insertScratchRowAndCount } from "./fresh-db.js";
import { repoRoot } from "./repo-fixture.js";

const version = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version;

test("M0-13/AC1 /healthz through the production image", async () => {
  const chub = await useChub();
  const response = await chub.request("/healthz");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", database: "ok", version });

  const id = response.headers.get("x-chub-correlation-id");
  const completed = (lines: Record<string, unknown>[]) =>
    lines.filter((line) => line.event === "http.request.completed" && line.correlation_id === id);
  const lines = await waitFor("the request's http.request.completed line", () => chub.logs(), {
    until: (log) => completed(log).length > 0,
  });
  expect(completed(lines)).toEqual([expect.objectContaining({ status: 200 })]);
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
});

// fresh-db-peer.test.ts does the same in its own file, in the same run.
test("M0-13/AC6 Each test file gets a fresh database", async () => {
  const chub = await useChub();
  expect(insertScratchRowAndCount(chub)).toBe(1);
});
