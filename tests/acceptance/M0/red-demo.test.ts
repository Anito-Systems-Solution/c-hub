// Deliberately red commit for the M0-13 definition of done; reverted next.
import { expect, test } from "vitest";
import { step, useChub } from "../harness/index.js";

test("RED-13/AC0 a scenario that expects a teapot", async () => {
  const chub = await useChub();
  const response = await step("request /healthz", () => chub.request("/healthz"));
  await step("expect teapot", () => {
    expect(response.status).toBe(418);
  });
});
