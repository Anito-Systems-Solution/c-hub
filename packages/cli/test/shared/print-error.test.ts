import { ChubError } from "@chub/core";
import { expect, test } from "vitest";
import { describeError, tildePath } from "../../src/shared/print-error.js";
import { RemoteError } from "../../src/shared/server-client.js";

const context = { correlationId: "01ABC", logPath: "~/.chub/logs/2026-12-07.jsonl" };

test("a local error prints its message and code, then the correlation id and log file", () => {
  const err = new ChubError("CHUB_E_NOT_LOGGED_IN", { message: "You're not signed in." });
  expect(describeError(err, context).lines).toEqual([
    "✖ You're not signed in.   [CHUB_E_NOT_LOGGED_IN]",
    "  Correlation id 01ABC · details in ~/.chub/logs/2026-12-07.jsonl",
  ]);
});

test("a server error keeps the server's code, hint and correlation id", () => {
  const err = new RemoteError({
    code: "CHUB_E_PROJECT_NOT_FOUND",
    message: "No Project.",
    hint: "Install the App.",
    correlationId: "01SRV",
    status: 404,
  });
  const printed = describeError(err, context);
  expect(printed.code).toBe("CHUB_E_PROJECT_NOT_FOUND");
  expect(printed.lines).toEqual([
    "✖ No Project.   [CHUB_E_PROJECT_NOT_FOUND]",
    "  Install the App.",
    "  Correlation id 01SRV · details in ~/.chub/logs/2026-12-07.jsonl",
  ]);
});

test("anything else is CHUB_E_INTERNAL without its message", () => {
  expect(describeError(new Error("secret detail"), context).lines[0]).toBe(
    "✖ Something went wrong inside chub.   [CHUB_E_INTERNAL]",
  );
});

test("paths under the home folder print with a tilde", () => {
  expect(tildePath("/home/ana/.chub/logs/x.jsonl", "/home/ana")).toBe("~/.chub/logs/x.jsonl");
  expect(tildePath("/tmp/x.jsonl", "/home/ana")).toBe("/tmp/x.jsonl");
});
