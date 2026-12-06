// A JSON Schema checker for the keywords docs/agents/map.schema.json uses, so `check:map` needs no dependency.
// A keyword it doesn't know is an error, not a silent pass: a schema edit can't loosen the check by accident.

const KNOWN = new Set([
  ...["$schema", "$id", "$defs", "$ref", "title", "description"],
  ...["type", "enum", "const", "pattern", "minLength", "minimum"],
  ...["properties", "required", "additionalProperties", "items", "minItems", "uniqueItems"],
]);

const typeOf = (value) => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
};
const isType = (value, type) => typeOf(value) === type || (type === "number" && typeOf(value) === "integer");
const join = (path, key) => (path ? `${path}.${key}` : String(key));

// Each scalar keyword: [keyword, whether the value breaks it, the problem].
const SCALAR_KEYWORDS = [
  ["enum", (allowed, value) => !allowed.includes(value), (allowed) => `must be one of ${allowed.join(", ")}`],
  ["const", (expected, value) => value !== expected, (expected) => `must be ${JSON.stringify(expected)}`],
  ["pattern", (pattern, value) => !new RegExp(pattern, "u").test(value), (pattern) => `must match ${pattern}`],
  ["minLength", (min, value) => value.length < min, () => "is too short"],
  ["minimum", (min, value) => value < min, (min) => `must be at least ${min}`],
];

function scalarErrors(schema, value) {
  if (schema.type && !isType(value, schema.type)) return [`must be ${schema.type}`];
  return SCALAR_KEYWORDS.filter(([keyword, isBroken]) => keyword in schema && isBroken(schema[keyword], value)).map(
    ([keyword, , problem]) => problem(schema[keyword]),
  );
}

function objectErrors(schema, value, { walk, path }) {
  if (typeOf(value) !== "object") return [];
  const properties = schema.properties ?? {};
  const missing = (schema.required ?? [])
    .filter((key) => !(key in value))
    .map((key) => `${join(path, key)}: is required`);
  const extra =
    schema.additionalProperties === false
      ? Object.keys(value)
          .filter((key) => !(key in properties))
          .map((key) => `${join(path, key)}: is not allowed`)
      : [];
  const nested = Object.entries(properties)
    .filter(([key]) => key in value)
    .flatMap(([key, child]) => walk(child, value[key], join(path, key)));
  return [...missing, ...extra, ...nested];
}

function arrayErrors(schema, value, { walk, path }) {
  if (!Array.isArray(value)) return [];
  const errors = [];
  if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: has too few items`);
  const keys = value.map((item) => JSON.stringify(item));
  if (schema.uniqueItems && new Set(keys).size !== keys.length) errors.push(`${path}: has duplicate items`);
  if (schema.items) value.forEach((item, i) => errors.push(...walk(schema.items, item, join(path, i))));
  return errors;
}

/** The ways `value` breaks `schema`, as `path.to.field: problem` strings; empty when it's valid. */
export function schemaErrors(schema, value) {
  const walk = (node, data, path) => {
    const unknown = Object.keys(node).filter((key) => !KNOWN.has(key));
    if (unknown.length > 0) throw new Error(`map.schema.json uses unsupported keywords: ${unknown.join(", ")}`);
    if (node.$ref) return walk(schema.$defs[node.$ref.replace("#/$defs/", "")], data, path);
    const scalar = scalarErrors(node, data).map((problem) => `${path || "(root)"}: ${problem}`);
    if (node.type && !isType(data, node.type)) return scalar;
    return [...scalar, ...objectErrors(node, data, { walk, path }), ...arrayErrors(node, data, { walk, path })];
  };
  return walk(schema, value, "");
}
