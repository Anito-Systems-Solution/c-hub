import { createHash } from "node:crypto";

/** SHA-256 of a secret (session id, device code, CLI token), hex: what is stored, so a database leak reveals none. */
export function sha256Hex(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
