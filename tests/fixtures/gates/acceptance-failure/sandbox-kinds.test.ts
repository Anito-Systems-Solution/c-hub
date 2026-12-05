// M0-13/AC2 fixture (#213): one scenario fails under two `[kind]` describes, as `describeEachSandbox` runs it on the
// org and the personal sandbox, so each run must leave its own bundle.
import { describe, expect, test } from "vitest";
import { step } from "../../../acceptance/harness/index.js";

for (const kind of ["org", "personal"]) {
  describe(`[${kind}]`, () => {
    test("FX-13/AC2 a scenario that fails on every sandbox kind", async () => {
      await step(`fail on ${kind}`, () => {
        expect(kind).toBe("none");
      });
    });
  });
}
