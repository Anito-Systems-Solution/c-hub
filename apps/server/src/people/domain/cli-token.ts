// A CLI token: what `chub login` keeps on a machine instead of any GitHub token (ADR 0008). Only its SHA-256 hash is
// stored (cli_tokens), with the Person, the machine's name and when it was created and last used.

import { randomBytes } from "node:crypto";
import { sha256Hex } from "./secret-hash.js";

const prefix = "chub_cli_";
const shape = /^chub_cli_[A-Za-z0-9_-]{43}$/;
/** Writing last-used on every request would write on every request; once a minute is enough. */
const touchAfterMs = 60 * 1000;

export function hashCliToken(token: string): string {
  return sha256Hex(token);
}

/** `chub_cli_` and 32 random bytes as base64url (43 characters), with the hash that is stored. */
export function newCliToken(): { token: string; tokenHash: string } {
  const token = `${prefix}${randomBytes(32).toString("base64url")}`;
  return { token, tokenHash: hashCliToken(token) };
}

/** Whether a bearer value could be a CLI token at all, so a malformed one never reaches the database. */
export function isCliTokenShaped(value: string): boolean {
  return shape.test(value);
}

export function isDueForTouch(lastUsedAt: Date, now: Date): boolean {
  return now.getTime() - lastUsedAt.getTime() >= touchAfterMs;
}
