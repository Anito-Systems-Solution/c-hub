// M0-13/AC4 fixture: a test Secret reaches a collected log (the CLI log folder of an isolated HOME).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { isolatedHome, TEST_SECRETS } from "../../../acceptance/harness/index.js";

test("FX-13/AC4 a scenario that logs a test Secret", () => {
  const home = isolatedHome();
  const lines = [
    { level: "info", event: "cli.started" },
    { level: "info", event: "cli.webhook", secret: TEST_SECRETS.webhookSecret },
  ];
  writeFileSync(join(home, ".chub/logs/2026-12-05.jsonl"), lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
});
