import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { type CommandResult, pnpm, repoRoot } from "./repo-fixture.js";

const gates = "tests/fixtures/gates";

/** Runs a gate tool the way CI does: a child process in the repo root with the repo's configs. */
function run(command: string, args: string[], cwd = repoRoot): CommandResult {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const bin = (tool: string): string => join(repoRoot, "node_modules/.bin", tool);
const python = (args: string[]): CommandResult => run("uv", ["run", "--locked", "--project", "workers/graph", ...args]);

interface EslintFile {
  filePath: string;
  messages: { ruleId: string | null; message: string }[];
}

function eslint(path: string): { status: number | null; files: EslintFile[] } {
  const result = run(bin("eslint"), ["--no-ignore", "--format", "json", path]);
  return { status: result.status, files: JSON.parse(result.stdout) as EslintFile[] };
}

interface JscpdReport {
  duplicates: { firstFile: { name: string }; secondFile: { name: string } }[];
}

/** Runs jscpd with the repo config, minus the ignores that keep the gate fixtures out of normal runs. */
function jscpd(path: string): { status: number | null; report: JscpdReport } {
  const config = JSON.parse(readFileSync(join(repoRoot, ".jscpd.json"), "utf8")) as { ignore: string[] };
  const ignore = config.ignore.filter((glob) => !glob.includes("test"));
  const output = mkdtempSync(join(tmpdir(), "chub-jscpd-"));
  const args = ["--reporters", "json", "--output", output, "--ignore", ignore.join(","), path];
  const result = run(bin("jscpd"), args);
  const report = JSON.parse(readFileSync(join(output, "jscpd-report.json"), "utf8")) as JscpdReport;
  return { status: result.status, report };
}

/** The repo's .prettierignore without the line that keeps the gate fixtures out of normal runs. */
function prettierIgnoreWithoutFixtures(): string {
  const lines = readFileSync(join(repoRoot, ".prettierignore"), "utf8").split("\n");
  const path = join(mkdtempSync(join(tmpdir(), "chub-prettier-")), ".prettierignore");
  writeFileSync(path, lines.filter((line) => !line.startsWith(gates)).join("\n"));
  return path;
}

const gateScripts = ["format:check", "lint", "typecheck", "dup", "knip", "deps", "py:lint", "py:type"];

test("M0-02/AC1 the real repo passes every quality gate", { timeout: 180_000 }, () => {
  for (const script of gateScripts) {
    const result = pnpm(repoRoot, [script]);
    const output = result.stdout + result.stderr;

    expect(result.status, `${script}:\n${output}`).toBe(0);
    expect(
      output.split("\n").filter((line) => /error/i.test(line)),
      script,
    ).toEqual([]);
  }
});

test("M0-02/AC2 size, nesting and complexity limits fail the build", () => {
  const { status, files } = eslint(`${gates}/eslint-limits`);
  const rules = files.flatMap((file) => file.messages.map((message) => message.ruleId));

  expect(status).toBe(1);
  expect(rules.sort()).toEqual(
    [
      "max-lines-per-function",
      "max-params",
      "max-depth",
      "complexity",
      "no-nested-ternary",
      "@typescript-eslint/no-explicit-any",
      "@typescript-eslint/no-non-null-assertion",
      "chub/todo-issue",
    ].sort(),
  );
});

test("M0-02/AC3 glossary Avoid words in domain identifiers fail the build", () => {
  const { status, files } = eslint(`${gates}/glossary/src/claims/domain`);
  const messages = files.flatMap((file) => file.messages.map((message) => message.message));

  expect(status).toBe(1);
  expect(messages).toHaveLength(2);
  expect(messages[0]).toMatch(/'taskLock'.*task → Work Item.*lock → Claim/);
  expect(messages[1]).toMatch(/'userConversation'.*conversation → Session/);
  expect(messages.join("\n")).not.toMatch(/githubAccountId|workspaceId/);
});

interface DepcruiseOutput {
  summary: { violations: { from: string; to: string; rule: { name: string } }[] };
}

test("M0-02/AC4 layer and feature boundaries fail the build", () => {
  // --exclude replaces the repo config's exclude, which keeps tests/fixtures/ out of normal runs.
  const depcruise = (outputType: string): CommandResult =>
    run(bin("depcruise"), ["--output-type", outputType, "--exclude", "node_modules", `${gates}/layers`]);
  const violations = (JSON.parse(depcruise("json").stdout) as DepcruiseOutput).summary.violations;
  const found = violations.map(
    ({ rule, to }) => `${rule.name} ${to.replace(`${gates}/layers/packages/demo/src/`, "")}`,
  );

  // Only the err reporter sets the exit code: the number of violations.
  expect(depcruise("err").status).toBe(4);
  expect(found.sort()).toEqual([
    "domain-no-infrastructure pg",
    "lifted-only-via-index lifted/floorplan/lib/routes.mjs",
    "no-deep-package-imports @chub/core/src/x",
    "no-feature-internals sessions/infra/store.pg.ts",
  ]);
});

test("M0-02/AC5 duplication and unused code fail the build", () => {
  const duplicates = jscpd(`${gates}/duplicates`);
  const pairs = duplicates.report.duplicates.map(({ firstFile, secondFile }) => [firstFile.name, secondFile.name]);

  expect(duplicates.status).not.toBe(0);
  expect(pairs).toEqual([["first.ts", "second.ts"]]);

  const unused = run(bin("knip"), ["--directory", `${gates}/unused`, "--reporter", "json"]);
  const issues = (JSON.parse(unused.stdout) as { issues: Record<string, { name: string }[]>[] }).issues;
  const names = (kind: string): string[] => issues.flatMap((issue) => (issue[kind] ?? []).map(({ name }) => name));

  expect(unused.status).not.toBe(0);
  expect(names("exports")).toEqual(["triple"]);
  expect(names("dependencies")).toEqual(["left-pad"]);
});

test("M0-02/AC6 formatting fails the build", () => {
  const prettier = run(bin("prettier"), [
    "--check",
    "--ignore-path",
    prettierIgnoreWithoutFixtures(),
    `${gates}/format`,
  ]);
  const ruff = python(["ruff", "format", "--check", "--no-force-exclude", `${gates}/format`]);

  expect(prettier.status).toBe(1);
  expect(prettier.stdout + prettier.stderr).toContain(`${gates}/format/bad.ts`);
  expect(ruff.status).toBe(1);
  expect(ruff.stdout + ruff.stderr).toContain(`${gates}/format/bad.py`);
});

test("M0-02/AC7 Python limits and types fail the build", () => {
  const ruff = python(["ruff", "check", "--no-force-exclude", "--output-format", "json", `${gates}/python`]);
  const codes = (JSON.parse(ruff.stdout) as { code: string }[]).map(({ code }) => code);
  const mypy = python(["mypy", "--strict", `${gates}/python/limits.py`]);

  expect(ruff.status).toBe(1);
  expect(codes).toEqual(expect.arrayContaining(["PLR0913", "C901"]));
  expect(mypy.status).toBe(1);
  expect(mypy.stdout).toContain("Function is missing a return type annotation");
});

test("M0-02/AC8 lifted code is exempt from size and style rules", () => {
  const lifted = "src/lifted/floorplan/big.mjs";
  const copy = "src/big.mjs";

  const { files } = eslint(`${gates}/lifted`);
  const reported = files.filter((file) => file.messages.length > 0).map((file) => file.filePath);
  expect(reported).toEqual([join(repoRoot, gates, "lifted", copy)]);

  const prettier = run(bin("prettier"), [
    "--check",
    "--ignore-path",
    prettierIgnoreWithoutFixtures(),
    `${gates}/lifted`,
  ]);
  expect(prettier.stdout + prettier.stderr).toContain(copy);
  expect(prettier.stdout + prettier.stderr).not.toContain(lifted);

  const names = jscpd(`${gates}/lifted`).report.duplicates.flatMap(({ firstFile, secondFile }) => [
    firstFile.name,
    secondFile.name,
  ]);
  expect(names).toContain(copy);
  expect(names.join("\n")).not.toContain(lifted);
});

test("M0-13/AC5 Mocks are rejected", () => {
  const mocks = `${gates}/mocks`;
  const { status, files } = eslint(mocks);
  const typescript = files.flatMap((file) =>
    file.messages.map(({ ruleId, message }) => `${ruleId ?? ""} ${message.split(" ")[0] ?? ""}`),
  );
  const ruff = python(["ruff", "check", "--no-force-exclude", "--output-format", "json", mocks]);
  const banned = (JSON.parse(ruff.stdout) as { code: string; filename: string }[]).map(
    ({ code, filename }) => `${code} ${filename.replace(join(repoRoot, mocks), mocks)}`,
  );
  const monkeypatch = run("node", ["scripts/check-mock-ban.mjs", mocks]);

  expect(status).toBe(1);
  expect(typescript.sort()).toEqual([
    "no-restricted-properties 'jest.mock'",
    "no-restricted-properties 'vi.doMock'",
    "no-restricted-properties 'vi.mock'",
    "no-restricted-properties 'vi.spyOn'",
  ]);
  expect(ruff.status).toBe(1);
  expect(banned).toEqual([`TID251 ${mocks}/unittest_mock.py`]);
  expect(monkeypatch.status).toBe(1);
  expect(monkeypatch.stdout.trim().split("\n")).toEqual([
    expect.stringMatching(new RegExp(`^${mocks}/test_monkeypatch.py:2: .test_reads_env. takes .monkeypatch.`)),
  ]);
});

test("M0-02 CI runs each gate as its own job", () => {
  const workflow = parse(readFileSync(join(repoRoot, ".github/workflows/quality.yml"), "utf8")) as {
    jobs: Record<string, { steps: { run?: string }[] }>;
  };
  // In gateScripts order; `migrations` (M0-05/AC8), `map` (#282) and `agents` (#306) come last and are checked in
  // their own tests.
  const jobs = [
    "format",
    "lint",
    "typecheck",
    "duplicates",
    "unused",
    "dependencies",
    "python-lint",
    "python-types",
    "migrations",
    "map",
    "agents",
  ];
  const runs = jobs.map((job) => workflow.jobs[job]?.steps.map((step) => step.run ?? "").join("\n") ?? "");

  expect(Object.keys(workflow.jobs).sort()).toEqual([...jobs].sort());
  gateScripts.forEach((script, index) => {
    expect(runs[index]).toContain(`pnpm ${script}`);
  });
});
