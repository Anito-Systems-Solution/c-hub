// M0-13/AC2 fixture: fails on purpose inside a named step, after one request.
import { expect, test } from "vitest";
import { step, useChub } from "../../../acceptance/harness/index.js";

test("FX-13/AC2 a scenario that expects a teapot", async () => {
  const chub = await useChub();
  const response = await step("request /healthz", () => chub.request("/healthz"));
  await step("expect teapot", () => {
    expect(response.status).toBe(418);
  });
});
