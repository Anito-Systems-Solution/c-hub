// M0-13/AC9 fixture: fails after a browser field got the client secret and a log line got a CLI token.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { browser, isolatedHome, step, TEST_SECRETS, useChub } from "../../../acceptance/harness/index.js";

test("FX-13/AC9 a failing scenario whose bundle holds Secrets", async () => {
  const chub = await useChub();
  const page = await (await browser()).newPage();
  await step("type the client secret", async () => {
    await page.setContent('<label>Client secret <input id="secret"></label>');
    await page.fill("#secret", TEST_SECRETS.clientSecret);
  });
  await step("log an Authorization header", async () => {
    const response = await chub.request("/healthz");
    const line = {
      level: "debug",
      event: "cli.request",
      correlation_id: response.headers.get("x-chub-correlation-id"),
      header: `Authorization: Bearer chub_cli_${randomBytes(16).toString("hex")}`,
    };
    writeFileSync(join(isolatedHome(), ".chub/logs/2026-12-05.jsonl"), `${JSON.stringify(line)}\n`);
  });
  await step("fail on purpose", () => {
    expect("redacted").toBe("published");
  });
});
