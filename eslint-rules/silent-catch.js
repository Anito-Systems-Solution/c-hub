// A catch must log, rethrow, or throw a new error with `cause` set to what it caught (verification.md §4, "Never swallowed").
const logMethods = new Set(["debug", "info", "warn", "error"]);

const functionTypes = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/**
 * Yields every AST node below `node`, using ESLint's visitor keys so TypeScript nodes are walked too.
 * Nested functions are skipped: a throw or log inside a callback doesn't run when the catch does.
 */
function* descendants(node, visitorKeys) {
  for (const key of visitorKeys[node.type] ?? []) {
    const children = [node[key]].flat();
    for (const child of children) {
      if (!child || typeof child.type !== "string" || functionTypes.has(child.type)) continue;
      yield child;
      yield* descendants(child, visitorKeys);
    }
  }
}

// `e as Error` and `e!` still pass the caught value on.
const unwrap = (node) =>
  node?.type === "TSAsExpression" || node?.type === "TSNonNullExpression" ? unwrap(node.expression) : node;
const isIdentifier = (node, name) =>
  unwrap(node)?.type === "Identifier" && name !== undefined && unwrap(node).name === name;

// `logger.error(...)`, `this.log.warn(...)`, `requestLogger.info(...)`: a log-level method on a logger.
function isLoggerCall(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;
  const { object, property } = node.callee;
  const objectName = object.type === "MemberExpression" ? object.property.name : object.name;
  return logMethods.has(property.name) && /^(log|logger)$|[a-z0-9](Log|Logger)$/.test(objectName ?? "");
}

function hasCause(argument, caught) {
  return (
    argument.type === "ObjectExpression" &&
    argument.properties.some(
      (property) =>
        property.type === "Property" && property.key.name === "cause" && isIdentifier(property.value, caught),
    )
  );
}

function isRethrow(node, caught) {
  if (node.type !== "ThrowStatement") return false;
  if (isIdentifier(node.argument, caught)) return true;
  return (
    node.argument.type === "NewExpression" && node.argument.arguments.some((argument) => hasCause(argument, caught))
  );
}

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    docs: { description: "Ban empty catches and catches that neither log, rethrow, nor throw with `cause`" },
    schema: [],
    messages: {
      silentCatch: "This catch swallows the error. Log it, rethrow it, or throw a new error with { cause }.",
    },
  },
  create(context) {
    const { visitorKeys } = context.sourceCode;
    return {
      CatchClause(node) {
        const caught = node.param?.type === "Identifier" ? node.param.name : undefined;
        for (const child of descendants(node.body, visitorKeys)) {
          if (isLoggerCall(child) || isRethrow(child, caught)) return;
        }
        context.report({ node, messageId: "silentCatch" });
      },
    };
  },
};
