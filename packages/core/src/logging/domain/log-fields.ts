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

// Fields whose values are Secrets wherever they appear, matched case-insensitively (`Authorization`, `privateKey`).
const secretFields = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "token",
  "password",
  "secret",
  "private_key",
  "privatekey",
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
  const name = field.toLowerCase();
  const parent = parentField?.toLowerCase();
  return secretFields.has(name) || (parent !== undefined && secretFieldsUnder[parent]?.has(name) === true);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// An array's items sit one level down and keep the array's field name as their parent (`body.items[0].password`).
function redactValue(value: unknown, parentField: string | undefined, depth: number): unknown {
  if (depth > maxDepth) return value;
  if (Array.isArray(value)) return value.map((item: unknown) => redactValue(item, parentField, depth + 1));
  if (!isPlainObject(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [field, child] of Object.entries(value)) {
    result[field] = isSecret(field, parentField) ? REDACTED : redactValue(child, field, depth + 1);
  }
  return result;
}

/** A copy of `fields` with every Secret-bearing key path replaced by "[redacted]", before anything is written. */
export function redactFields(fields: Record<string, unknown>): Record<string, unknown> {
  return redactValue(fields, undefined, 0) as Record<string, unknown>;
}
