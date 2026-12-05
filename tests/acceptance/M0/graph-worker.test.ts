import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { type CommandResult, jsonLines, repoRoot } from "./repo-fixture.js";

const worker = join(repoRoot, "workers/graph");
const schemaPath = join(repoRoot, "packages/core/schemas/graph-json-v1.schema.json");
const correlationId = "01JHTESTCORR00000000000000";
const fixedSha = "9701b0d38fe99b23cd8c7b3aba1732f3a5327038";

/** Runs the worker through `uv run`, exactly as the server will in M3-06. */
function extract(repo: string, out: string): CommandResult {
  const result = spawnSync("uv", ["run", "--locked", "chub-graph", "extract", repo, "--out", out], {
    cwd: worker,
    env: { ...process.env, CHUB_CORRELATION_ID: correlationId },
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** A git repo with `a.py` and `b.ts` and fixed author, committer and dates, so its HEAD SHA is fixed. */
function fixedRepo(): string {
  const repo = join(mkdtempSync(join(tmpdir(), "chub-graph-")), "repo");
  mkdirSync(repo);
  writeFileSync(join(repo, "a.py"), "def a() -> int:\n    return 1\n");
  writeFileSync(join(repo, "b.ts"), "export const b = 2;\n");
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "chub test",
    GIT_AUTHOR_EMAIL: "test@chub.invalid",
    GIT_AUTHOR_DATE: "2025-01-01T00:00:00Z",
    GIT_COMMITTER_NAME: "chub test",
    GIT_COMMITTER_EMAIL: "test@chub.invalid",
    GIT_COMMITTER_DATE: "2025-01-01T00:00:00Z",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  };
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["add", "a.py", "b.ts"],
    ["commit", "-q", "-m", "fixture"],
  ]) {
    execFileSync("git", args, { cwd: repo, env });
  }
  return repo;
}

/** Validates with the same JSON Schema library the worker's own tests use. */
function validate(document: string): CommandResult {
  const script =
    "import json, sys; from jsonschema import Draft202012Validator as V; " +
    "V(json.load(open(sys.argv[1]))).validate(json.load(open(sys.argv[2])))";
  const result = spawnSync("uv", ["run", "--locked", "python", "-c", script, schemaPath, document], {
    cwd: worker,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("M0-06/AC1 extracting a real repo writes valid, empty Graph JSON v1", () => {
  const repo = fixedRepo();
  const out = join(mkdtempSync(join(tmpdir(), "chub-graph-out-")), "graph.json");

  const result = extract(repo, out);

  expect(result.status, result.stderr).toBe(0);
  const check = validate(out);
  expect(check.status, check.stderr).toBe(0);
  expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({
    version: 1,
    repo: { commit: fixedSha },
    nodes: [],
    edges: [],
    communities: [],
  });
  const lines = jsonLines(result.stderr);
  const started = lines.find((line) => line.event === "graph.extract.started");
  const completed = lines.find((line) => line.event === "graph.extract.completed");
  expect(started).toMatchObject({ module: "graph-worker", correlation_id: correlationId });
  expect(completed).toMatchObject({ module: "graph-worker", correlation_id: correlationId });
  expect(typeof completed?.duration_ms).toBe("number");
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
}, 120_000);

test("M0-06/AC3 a path that isn't a git repo fails with a code", () => {
  const dir = mkdtempSync(join(tmpdir(), "chub-graph-empty-"));
  const out = join(mkdtempSync(join(tmpdir(), "chub-graph-out-")), "graph.json");

  const result = extract(dir, out);

  expect(result.status).toBe(2);
  expect(existsSync(out)).toBe(false);
  const errors = jsonLines(result.stderr).filter((line) => line.level === "error");
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatchObject({
    event: "graph.extract.failed",
    error: { code: "CHUB_E_GRAPH_REPO_NOT_FOUND", message: expect.stringContaining(dir) as unknown },
  });
}, 120_000);

interface Workflow {
  on: Record<string, { branches?: string[]; paths?: string[] } | null>;
  jobs: Record<string, { defaults?: { run?: { "working-directory"?: string } }; steps: { run?: string }[] }>;
}

test("M0-06/AC6 Python tests run in CI on every PR and push", () => {
  const file = ".github/workflows/test-python.yml";
  const lint = spawnSync("actionlint", [file], { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const workflow = parse(readFileSync(join(repoRoot, file), "utf8")) as Workflow;
  expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "push"]);
  expect(workflow.on.pull_request).toBeNull();
  expect(workflow.on.push).toEqual({ branches: ["main", "milestone/**"] });
  const [job] = Object.values(workflow.jobs);
  expect(job?.defaults?.run?.["working-directory"]).toBe("workers/graph");
  expect(job?.steps.map((step) => step.run).filter(Boolean)).toEqual(["uv sync --frozen", "uv run pytest"]);
});
