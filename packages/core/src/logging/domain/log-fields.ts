/** The fields verification.md §4 names, plus anything else a boundary wants on the line. */
export interface LogFields {
  correlation_id?: string;
  workspace_id?: string;
  project_id?: string;
  session_id?: string;
  duration_ms?: number;
  [field: string]: unknown;
}

export const REDACTED = "[redacted]";

// Fields whose values are Secrets wherever they appear.
const secretFields = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "token",
  "password",
  "secret",
  "private_key",
  "privateKey",
  "client_secret",
]);
// `code` is an OAuth authorization code only inside a request's query or body; `error.code` must stay readable.
const secretFieldsUnder: Readonly<Record<string, ReadonlySet<string>>> = {
  query: new Set(["code"]),
  body: new Set(["code"]),
};
// Top-level keys plus three levels of nesting below them.
const maxDepth = 4;

function isSecret(field: string, parentField: string | undefined): boolean {
  return secretFields.has(field) || (parentField !== undefined && secretFieldsUnder[parentField]?.has(field) === true);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function redactObject(
  fields: Record<string, unknown>,
  parentField: string | undefined,
  depth: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(fields)) {
    if (isSecret(field, parentField)) result[field] = REDACTED;
    else if (isPlainObject(value) && depth < maxDepth) result[field] = redactObject(value, field, depth + 1);
    else result[field] = value;
  }
  return result;
}

/** A copy of `fields` with every Secret-bearing key path replaced by "[redacted]", before anything is written. */
export function redactFields(fields: Record<string, unknown>): Record<string, unknown> {
  return redactObject(fields, undefined, 1);
}
