import { expect, test } from "vitest";
import { redactFields } from "../../src/index.js";

test("redaction reaches three levels down but leaves error.code readable", () => {
  const redacted = redactFields({
    a: { b: { c: { password: "p" } } },
    code: "top-level code stays",
    error: { code: "CHUB_E_INTERNAL" },
    body: { code: "oauth-code" },
  });

  expect(redacted).toEqual({
    a: { b: { c: { password: "[redacted]" } } },
    code: "top-level code stays",
    error: { code: "CHUB_E_INTERNAL" },
    body: { code: "[redacted]" },
  });
});
