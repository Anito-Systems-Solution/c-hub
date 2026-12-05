import { expect, test } from "vitest";
import { ChubError, causeChain, errorFields } from "../../src/index.js";

test("an error without a cause has an empty chain", () => {
  expect(causeChain(new Error("alone"))).toEqual([]);
});

test("the chain runs outermost first, with each cause's code and message", () => {
  const root = Object.assign(new Error("connection reset"), { code: "ECONNRESET" });
  const middle = new ChubError("CHUB_E_VALIDATION", { cause: root });
  const outer = new ChubError("CHUB_E_INTERNAL", { cause: middle });

  expect(causeChain(outer)).toEqual([
    { code: "CHUB_E_VALIDATION", message: "The request isn't valid." },
    { code: "ECONNRESET", message: "connection reset" },
  ]);
});

test("a thrown non-error cause is kept as text", () => {
  expect(causeChain(new Error("outer", { cause: "plain string" }))).toEqual([
    { code: "CHUB_E_INTERNAL", message: "plain string" },
  ]);
});

test("a cause cycle stops instead of looping", () => {
  const first = new Error("first");
  const second = new Error("second", { cause: first });
  first.cause = second;

  expect(causeChain(first)).toEqual([{ code: "CHUB_E_INTERNAL", message: "second" }]);
});

test("a very long chain is cut at ten causes", () => {
  let err = new Error("0");
  for (let depth = 1; depth <= 20; depth += 1) err = new Error(String(depth), { cause: err });

  expect(causeChain(err)).toHaveLength(10);
});

test("error fields carry the code, message, stack and chain", () => {
  const fields = errorFields(new ChubError("CHUB_E_INTERNAL", { message: "db down", cause: new Error("reset") }));

  expect(fields).toMatchObject({ code: "CHUB_E_INTERNAL", message: "db down", cause: [{ message: "reset" }] });
  expect(fields.stack).toContain("ChubError: db down");
});
