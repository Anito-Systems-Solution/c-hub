// One ESLint config for the whole repo (CODING_STANDARDS.md, ADR 0009).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import glossaryWords from "./eslint-rules/glossary-words.js";
import silentCatch from "./eslint-rules/silent-catch.js";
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

const noMocks = "No mocks: test against the real system (CODING_STANDARDS.md, Testing and TDD).";

export default tseslint.config(
  {
    // The gate fixtures break the rules on purpose; the acceptance tests lint them with --no-ignore.
    ignores: ["reference/", "**/node_modules/", "**/dist/", ".agents/", "tests/fixtures/"],
  },
  js.configs.recommended,
  {
    files: ["**/*.ts"],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        // A module's test/ sits outside its own tsconfig (rootDir is src), so it is checked with the root tsconfig.
        projectService: {
          allowDefaultProject: ["{apps,packages}/*/test/*/*.test.ts", "packages/cli/tsup.config.ts"],
          defaultProject: "tsconfig.json",
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 1000,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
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
    plugins: {
      chub: { rules: { "glossary-words": glossaryWords, "silent-catch": silentCatch, "todo-issue": todoIssue } },
    },
    rules: {
      ...sizeAndStyle,
      "chub/todo-issue": "error",
      "chub/silent-catch": "error",
      "chub/glossary-words": [
        "error",
        { exceptions: { message: "`Error.message` is the JavaScript built-in, not a Prompt" } },
      ],
    },
  },
  {
    // Mock ban (CODING_STANDARDS.md, Testing and TDD): test against the real system, never a mock of it.
    files: ["**/*.test.ts", "**/test/**", "tests/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        ...["mock", "doMock", "spyOn"].map((property) => ({ object: "vi", property, message: noMocks })),
        { object: "jest", message: noMocks },
      ],
    },
  },
  {
    // Lifted code keeps its upstream shape (ADR 0001); only size and style rules are waived.
    files: ["**/src/lifted/**"],
    rules: Object.fromEntries(Object.keys(sizeAndStyle).map((rule) => [rule, "off"])),
  },
);
