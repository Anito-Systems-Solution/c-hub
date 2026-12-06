// The error-body parsing behind the web app's error banner (verification.md §4): code and correlation id always shown.
import { describe, expect, test } from "vitest";
import { toFailureReport } from "../../src/shared/api.js";

describe("toFailureReport", () => {
  test("takes chub's coded error body", () => {
    const body = {
      error: { code: "CHUB_E_DB_UNAVAILABLE", message: "chub can't reach its database.", hint: "Try again." },
    };
    expect(toFailureReport({ status: 503, body, correlationId: "01JH" })).toEqual({
      code: "CHUB_E_DB_UNAVAILABLE",
      message: "chub can't reach its database.",
      hint: "Try again.",
      correlationId: "01JH",
    });
  });

  test("stands in the HTTP status when the body has no code", () => {
    for (const body of [undefined, "<html>", { error: "nope" }, { error: { message: "no code" } }]) {
      expect(toFailureReport({ status: 502, body, correlationId: "01JH" })).toEqual({
        code: "HTTP 502",
        message: "chub answered HTTP 502 without an error code.",
        correlationId: "01JH",
      });
    }
  });
});
