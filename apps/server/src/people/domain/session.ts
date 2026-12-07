import { randomBytes } from "node:crypto";
import { sha256Hex } from "./secret-hash.js";

const hour = 60 * 60 * 1000;
/** Sliding expiry: a session nobody used for 30 days is gone. */
const lifetimeMs = 30 * 24 * hour;
/** Renewing on every request would write on every request; once an hour is enough for a 30-day window. */
const renewAfterMs = hour;
const idBytes = 32;

/** A Person's signed-in browser session. Not a Session in GLOSSARY.md's sense, which is an Agent's. */
export interface SignInSession {
  /** SHA-256 of the cookie's id, hex. The id itself is never stored. */
  idHash: string;
  personId: string;
  createdAt: Date;
  lastSeenAt: Date;
}

export function hashSessionId(id: string): string {
  return sha256Hex(id);
}

/** A random 32-byte session id for the cookie, and the hash that is stored. */
export function newSessionId(): { id: string; idHash: string } {
  const id = randomBytes(idBytes).toString("base64url");
  return { id, idHash: hashSessionId(id) };
}

export function isExpired(session: SignInSession, now: Date): boolean {
  return now.getTime() - session.lastSeenAt.getTime() > lifetimeMs;
}

export function isDueForRenewal(session: SignInSession, now: Date): boolean {
  return now.getTime() - session.lastSeenAt.getTime() >= renewAfterMs;
}

/** The cookie's Max-Age, in seconds. */
export const sessionMaxAgeSeconds = lifetimeMs / 1000;
