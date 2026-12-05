// One ESLint config for the whole repo (CODING_STANDARDS.md, ADR 0009).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import glossaryWords from "./eslint-rules/glossary-words.js";
import todoIssue from "./eslint-rules/todo-issue.js";

const sizeAndStyle = {
  "max-lines": ["error", { max: 300 }],
  "max-lines-per-function": ["error", { max: 40 }],
  "max-params": ["error", 3],
  complexity: ["error", 10],
  "max-depth": ["error", 3],
  "no-else-return": "error",
  "no-nested-ternary": "error",
};

export default tseslint.config(
  {
    // The gate fixtures break the rules on purpose; the acceptance tests lint them with --no-ignore.
    ignores: ["reference/", "**/node_modules/", "**/dist/", ".agents/", "tests/fixtures/"],
  },
  js.configs.recommended,
  {
    files: ["**/*.ts"],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly" } },
  },
  {
    plugins: { chub: { rules: { "glossary-words": glossaryWords, "todo-issue": todoIssue } } },
    rules: {
      ...sizeAndStyle,
      "chub/todo-issue": "error",
      "chub/glossary-words": ["error", { exceptions: {} }],
    },
  },
  {
    // Lifted code keeps its upstream shape (ADR 0001); only size and style rules are waived.
    files: ["**/src/lifted/**"],
    rules: Object.fromEntries(Object.keys(sizeAndStyle).map((rule) => [rule, "off"])),
  },
);
