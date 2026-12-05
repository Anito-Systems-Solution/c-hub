// A to-do comment must name the issue that tracks it, as `TODO(#123)` (CODING_STANDARDS.md, Self-documenting code).
const bareTodo = /\bTODO\b(?!\(#\d+\))/;

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "suggestion",
    docs: { description: "Allow TODO comments only as TODO(#n), naming an issue" },
    schema: [],
    messages: { bareTodo: "Write TODO(#n) with the issue number that tracks this work." },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (bareTodo.test(comment.value)) context.report({ loc: comment.loc, messageId: "bareTodo" });
        }
      },
    };
  },
};
