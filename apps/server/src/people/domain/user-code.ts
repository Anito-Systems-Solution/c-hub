import { randomInt } from "node:crypto";

// RFC 8628's "user code", called the approval code here: GLOSSARY.md says Person, not user.

/** 20 consonants (RFC 8628 §6.1): no vowels, so no words, and nothing that looks like a digit (no O, I, L). */
const alphabet = "BCDFGHJKMNPQRSTVWXYZ";
const length = 8;
const shape = new RegExp(`^[${alphabet}]{${String(length)}}$`);

/** A new approval code, 8 characters of the alphabet, stored without its dash. */
export function newApprovalCode(): string {
  return Array.from({ length }, () => alphabet.charAt(randomInt(alphabet.length))).join("");
}

/** How a person sees and types it: `XXXX-XXXX`. */
export function displayApprovalCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** What a person typed (any case, with or without the dash or spaces) as the stored code, or undefined if it can't be one. */
export function parseApprovalCode(typed: string): string | undefined {
  const code = typed.toUpperCase().replaceAll(/[\s-]/g, "");
  return shape.test(code) ? code : undefined;
}
