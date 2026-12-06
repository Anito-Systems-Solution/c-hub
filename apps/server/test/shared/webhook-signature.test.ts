import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { isValidSignature } from "../../src/shared/github-webhook.route.js";

const secret = "webhook-secret-for-tests";
const body = Buffer.from('{"action":"created","installation":{"id":1}}');
const signed = (payload: Buffer, key = secret) => `sha256=${createHmac("sha256", key).update(payload).digest("hex")}`;

test("GitHub's sha256 HMAC of the raw body is accepted", () => {
  expect(isValidSignature(body, signed(body), secret)).toBe(true);
});

test("a signature made with another secret is refused", () => {
  expect(isValidSignature(body, signed(body, "another-secret"), secret)).toBe(false);
});

test("a missing, empty, malformed or sha1 header is refused", () => {
  for (const header of [undefined, "", "sha256=", "sha256=zz", signed(body).replace("sha256=", "sha1=")])
    expect(isValidSignature(body, header, secret)).toBe(false);
});

test("a body changed after signing is refused, even by one byte", () => {
  const changed = Buffer.from(body.toString().replace("1", "2"));
  expect(isValidSignature(changed, signed(body), secret)).toBe(false);
});
