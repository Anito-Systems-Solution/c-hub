import { expect, test } from "vitest";
import { createLogger } from "../../src/index.js";

test("a logger at warn drops debug and info lines and keeps warn and error", () => {
  const levels: unknown[] = [];
  const write = (line: string): void => {
    levels.push((JSON.parse(line) as { level: unknown }).level);
  };
  const logger = createLogger({ module: "server", level: "warn", destination: { write } }).child({ feature: "probe" });

  logger.debug("probe.debug");
  logger.info("probe.info");
  logger.warn("probe.warn");
  logger.error("probe.error", new Error("boom"));

  expect(levels).toEqual(["warn", "error"]);
});
