import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { expiredLogs, openCliLogger } from "../../src/shared/cli-logger.fs.js";

const now = new Date("2026-12-07T10:00:00Z");

test("log files older than 14 days expire; newer ones and other files stay", () => {
  const files = ["2026-11-22.jsonl", "2026-11-23.jsonl", "2026-12-07.jsonl", "notes.txt", "2026-10-01.log"];
  expect(expiredLogs(files, now)).toEqual(["2026-11-22.jsonl"]);
});

test("starting a logger deletes expired files and writes JSON lines to today's file", () => {
  const home = mkdtempSync(join(tmpdir(), "chub-log-"));
  mkdirSync(join(home, "logs"));
  writeFileSync(join(home, "logs", "2026-01-01.jsonl"), "{}\n");
  const { logger, path } = openCliLogger({ home, command: "status", now });
  logger.info("cli.command.started", { correlation_id: "c1" });
  expect(existsSync(join(home, "logs", "2026-01-01.jsonl"))).toBe(false);
  expect(path).toBe(join(home, "logs", "2026-12-07.jsonl"));
  expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({
    event: "cli.command.started",
    correlation_id: "c1",
    feature: "status",
  });
});
