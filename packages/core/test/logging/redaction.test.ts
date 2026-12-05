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

test("redaction ignores case and walks into arrays", () => {
  const redacted = redactFields({
    headers: { Authorization: "Bearer x", "Set-Cookie": "s=1" },
    body: { items: [{ privateKey: "k" }, "plain"] },
  });

  expect(redacted).toEqual({
    headers: { Authorization: "[redacted]", "Set-Cookie": "[redacted]" },
    body: { items: [{ privateKey: "[redacted]" }, "plain"] },
  });
});
