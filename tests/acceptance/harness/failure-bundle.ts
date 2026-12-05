// The failure bundle (verification.md §5) and the per-test and per-file hooks behind it. This module is the
// acceptance project's setup file, so every scenario gets the hooks, including the ones that start nothing.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterAll, afterEach, beforeEach, type TestContext } from "vitest";
import { checkForLeaks } from "./secret-leak-check.js";

type Test = TestContext["task"];
type BundleWriter = (dir: string, correlationIds: readonly string[]) => Promise<void> | void;
type Cleanup = () => Promise<void> | void;
type ScenarioCheck = () => Promise<string[]> | string[];

export const repoRoot = resolve(import.meta.dirname, "../../..");

const scenario = { failedStep: undefined as string | undefined, lastStep: "", correlationIds: [] as string[] };
const bundleWriters: BundleWriter[] = [];
const scenarioChecks: ScenarioCheck[] = [];
const scenarioCleanups: Cleanup[] = [];
const fileCleanups: Cleanup[] = [];

/** Names a step, so a failure bundle says which step failed. */
export async function step<T>(name: string, run: () => T | Promise<T>): Promise<T> {
  try {
    const result = await run();
    scenario.lastStep = name;
    return result;
  } catch (error) {
    scenario.failedStep ??= name;
    throw error;
  }
}

/** Records a correlation id the current scenario used, so the bundle keeps its log lines. */
export function recordCorrelationId(id: string): void {
  scenario.correlationIds.push(id);
}

/** Adds files to the bundle of a failing scenario in this file. */
export function onScenarioFailure(write: BundleWriter): void {
  bundleWriters.push(write);
}

/**
 * Runs after each scenario, before its bundle: any problem it returns fails the scenario and writes a bundle
 * listing it, even when the test body passed (a replay mismatch the server handled still fails, M0-14).
 */
export function onScenarioCheck(check: ScenarioCheck): void {
  scenarioChecks.push(check);
}

/** Runs after each scenario, after its bundle is written. */
export function onScenarioEnd(cleanup: Cleanup): void {
  scenarioCleanups.push(cleanup);
}

/** Runs once after the file, after the leak check. */
export function onFileEnd(cleanup: Cleanup): void {
  fileCleanups.unshift(cleanup);
}

/** Where bundles go: `test-results/failure-bundles/`, or `CHUB_FAILURE_BUNDLES` for the harness's own fixture runs. */
export function bundleRoot(): string {
  return process.env.CHUB_FAILURE_BUNDLES ?? join(repoRoot, "test-results", "failure-bundles");
}

/**
 * `M0-13/AC2 …` → `M0-13__AC2`; a test without a scenario ID gets a slug of its name. A scenario that runs once per
 * variant under a `[variant]` describe (`describeEachSandbox`'s `[org]` and `[personal]`) gets `__<variant>` added,
 * so each run keeps its own bundle (#213).
 */
function scenarioDirectory(test: Test): string {
  const id = scenarioIdOf(test.name) ?? test.name.slice(0, 60);
  return [id, ...variantsOf(test)]
    .join("/")
    .replaceAll("/", "__")
    .replaceAll(/[^\w.-]+/g, "_");
}

/** A describe named `[variant]`, such as `describeEachSandbox`'s `[org]`. */
const variantDescribe = /^\[([^\]]+)\]$/;

/** The `[variant]` describes around a test, outermost first. */
function variantsOf(test: Test): string[] {
  const variants: string[] = [];
  for (let suite = test.suite; suite !== undefined; suite = suite.suite) {
    const variant = variantDescribe.exec(suite.name)?.[1];
    if (variant !== undefined) variants.unshift(variant);
  }
  return variants;
}

/** Keeps only the JSON lines that carry one of the scenario's correlation ids. */
export function linesFor(text: string, correlationIds: readonly string[]): string[] {
  return text.split("\n").filter((line) => correlationIds.some((id) => line.includes(`"correlation_id":"${id}"`)));
}

/** Runs every step even when an earlier one fails, and returns the failures for the caller to report together. */
async function runAll(steps: Cleanup[]): Promise<string[]> {
  const failures: string[] = [];
  for (const run of steps) {
    await Promise.resolve()
      .then(run)
      .then(undefined, (error: unknown) => failures.push(error instanceof Error ? error.message : String(error)));
  }
  return failures;
}

const scenarioIdOf = (testName: string) => /^(\S+\/AC\d+)\b/.exec(testName)?.[1];

function failingStepLine(): string {
  if (scenario.failedStep !== undefined) return scenario.failedStep;
  return `(not inside a step; last finished step: ${scenario.lastStep || "none"})`;
}

function errorBlock(test: Test): string[] {
  const [error] = test.result?.errors ?? [];
  const stack = (error?.stack ?? "").split("\n").slice(0, 12).join("\n");
  return ["## Error", "", "```", error?.message ?? "unknown error", stack, "```"];
}

function checksBlock(checkProblems: string[]): string[] {
  if (checkProblems.length === 0) return [];
  return ["## Scenario checks failed", "", ...checkProblems.map((problem) => `- ${problem}`), ""];
}

interface Findings {
  /** What the scenario checks reported. */
  checks: string[];
  /** Bundle files that could not be written. */
  notCollected: string[];
}

function summaryOf(test: Test, dir: string, { checks, notCollected }: Findings): string {
  const id = scenarioIdOf(test.name) ?? "(no scenario ID)";
  const notCollectedBlock =
    notCollected.length > 0 ? ["", "## Not collected", "", ...notCollected.map((file) => `- ${file}`)] : [];
  return [
    `# Failure bundle: ${id}`,
    "",
    `- Scenario: ${id}`,
    `- Test: ${test.name}`,
    `- File: ${relative(repoRoot, test.file.filepath)}`,
    `- Failing step: ${failingStepLine()}`,
    `- Correlation ids: ${scenario.correlationIds.join(", ") || "none"}`,
    `- Bundle: ${dir}/ (${readdirSync(dir).sort().join(", ")})`,
    "",
    ...checksBlock(checks),
    ...(test.result?.state === "fail" ? errorBlock(test) : []),
    ...notCollectedBlock,
    "",
  ].join("\n");
}

async function writeBundle(test: Test, checks: string[]): Promise<void> {
  const dir = join(bundleRoot(), scenarioDirectory(test));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const notCollected = await runAll(bundleWriters.map((write) => () => write(dir, scenario.correlationIds)));
  const summary = summaryOf(test, dir, { checks, notCollected });
  writeFileSync(join(dir, "summary.md"), summary);
  console.log(summary);
}

beforeEach(() => {
  scenario.failedStep = undefined;
  scenario.lastStep = "";
  scenario.correlationIds = [];
});

async function runChecks(): Promise<string[]> {
  const problems: string[] = [];
  const failures = await runAll(
    scenarioChecks.map((check) => async () => {
      problems.push(...(await check()));
    }),
  );
  return [...problems, ...failures.map((failure) => `scenario check failed: ${failure}`)];
}

afterEach(async (context) => {
  const checks = await runChecks();
  if (context.task.result?.state === "fail" || checks.length > 0) await writeBundle(context.task, checks);
  const problems = await runAll(scenarioCleanups);
  if (checks.length > 0) throw new Error(`scenario checks failed: ${checks.join("; ")}`);
  if (problems.length > 0) throw new Error(`harness cleanup failed: ${problems.join("; ")}`);
});

afterAll(async () => {
  const problems = await runAll([checkForLeaks, ...fileCleanups]);
  if (problems.length > 0) throw new Error(problems.join("\n"));
});
