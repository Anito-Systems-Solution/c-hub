// M0-13/AC3 fixture: waits in the browser for text that never comes.
import { test } from "vitest";
import { browser, step, useChub, waitForText } from "../../../acceptance/harness/index.js";

test("FX-13/AC3 a browser scenario that waits for missing text", async () => {
  const chub = await useChub();
  const page = await (await browser()).newPage();
  await step("open /healthz", () => page.goto(`${chub.baseUrl}/healthz`));
  await step("wait for nope", () => waitForText(page, "nope", { timeoutMs: 2000 }));
});
