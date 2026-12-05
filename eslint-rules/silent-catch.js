// A catch must log, rethrow, or throw a new error with `cause` set to what it caught (verification.md §4, "Never swallowed").
const logMethods = new Set(["trace", "debug", "info", "warn", "error", "fatal"]);

/** Yields every AST node below `node`, using ESLint's visitor keys so TypeScript nodes are walked too. */
function* descendants(node, visitorKeys) {
  for (const key of visitorKeys[node.type] ?? []) {
    const children = [node[key]].flat();
    for (const child of children) {
      if (!child || typeof child.type !== "string") continue;
      yield child;
      yield* descendants(child, visitorKeys);
    }
  }
}

const isIdentifier = (node, name) => node?.type === "Identifier" && name !== undefined && node.name === name;

// `logger.error(...)`, `this.log.warn(...)`: a log-level method on something named log or logger.
function isLoggerCall(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;
  const { object, property } = node.callee;
  const objectName = object.type === "MemberExpression" ? object.property.name : object.name;
  return logMethods.has(property.name) && /(^|[a-z])(log|logger|Log|Logger)$/.test(objectName ?? "");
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
