import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { gateOnlyRepo, jsonLines, outputTail, pnpm, repoCopy, repoRoot } from "./repo-fixture.js";

interface LayoutConfig {
  patterns: { pattern: string; purpose: string }[];
}

test("M0-01/AC1 the real repo passes the layout gate", () => {
  const result = pnpm(repoRoot, ["check:layout", "--format=json"]);
  const lines = jsonLines(result.stdout);

  expect(result.status, outputTail(result)).toBe(0);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ event: "layout.checked", violations: 0 });
  expect(lines[0]?.files).toBeGreaterThan(100);
  expect(lines.some((line) => line.level === "error")).toBe(false);
});

test("M0-01/AC2 a misplaced file fails the gate", () => {
  const repo = gateOnlyRepo(["apps/server/src/utils/helpers.ts"]);

  const json = pnpm(repo, ["check:layout", "--format=json"]);
  expect(json.status, outputTail(json)).toBe(1);
  expect(jsonLines(json.stdout), outputTail(json)).toContainEqual(
    expect.objectContaining({
      event: "layout.violation",
      level: "error",
      path: "apps/server/src/utils/helpers.ts",
      reason: "no-matching-pattern",
    }),
  );

  const human = pnpm(repo, ["check:layout"]);
  expect(human.status, outputTail(human)).toBe(1);
  expect(human.stdout).toContain("apps/server/src/utils/helpers.ts");
  expect(human.stdout).toMatch(/nearest allowed:.*<module>\/src\/<feature>\/index\.ts/s);
});

test("M0-01/AC3 a badly named file fails the gate", () => {
  const repo = gateOnlyRepo([
    "apps/server/src/claims/transport/ClaimRoute.ts",
    "packages/cli/src/sessions/infra/spool.ts",
  ]);

  const result = pnpm(repo, ["check:layout", "--format=json"]);
  const violations = jsonLines(result.stdout).filter((line) => line.event === "layout.violation");

  expect(result.status, outputTail(result)).toBe(1);
  expect(violations, outputTail(result)).toEqual([
    expect.objectContaining({ path: "apps/server/src/claims/transport/ClaimRoute.ts", reason: "not-kebab-case" }),
    expect.objectContaining({ path: "packages/cli/src/sessions/infra/spool.ts", reason: "missing-role-suffix" }),
  ]);
});

test("M0-01/AC4 pnpm layout prints the allowed tree", () => {
  const config = JSON.parse(readFileSync(join(repoRoot, "layout.config.json"), "utf8")) as LayoutConfig;

  const result = pnpm(repoRoot, ["layout"]);

  expect(result.status).toBe(0);
  for (const { pattern, purpose } of config.patterns) {
    const lines = result.stdout.split("\n").filter((line) => line.trim().startsWith(`${pattern} `));
    expect(lines, pattern).toHaveLength(1);
    expect(lines[0]).toContain(purpose);
  }
  expect(result.stdout).toMatch(/^\(root\)$/m);
  expect(result.stdout).toMatch(/^tests\/$/m);
});

test("M0-01/AC-L1 chub's own Project config files are allowed from the start", () => {
  const result = pnpm(repoRoot, ["layout"]);
  expect(result.stdout).toMatch(
    /chub\.\*\.json +chub Project config: Secret names \(M6\), Skills lockfile \(M7\), evolution settings \(M9\)/,
  );

  const repo = gateOnlyRepo(["chub.secrets.json", "chub.skills.lock.json", "chub.evolution.json"]);
  const check = pnpm(repo, ["check:layout"]);
  expect(check.status, outputTail(check)).toBe(0);
});

test("M0-01/AC-L2 pnpm never installs into a fixture repo, even when vitest wasn't launched by pnpm (#198)", () => {
  // `pnpm test:acceptance` tells child pnpm runs not to install; vitest launched any other way (an IDE, an Agent,
  // node_modules/.bin/vitest) doesn't, and pnpm then installs the copied package.json's devDependencies. This is that
  // launcher's environment: the fixture's pnpm() must pin the setting itself.
  const launcherEnv = { ...process.env };
  delete launcherEnv.pnpm_config_verify_deps_before_run;
  const repo = gateOnlyRepo(["apps/server/src/utils/helpers.ts"]);

  const result = pnpm(repo, ["check:layout", "--format=json"], launcherEnv);

  expect(existsSync(join(repo, "node_modules")), "pnpm installed into the fixture repo").toBe(false);
  expect(jsonLines(result.stdout), outputTail(result)).toContainEqual(
    expect.objectContaining({ event: "layout.violation", path: "apps/server/src/utils/helpers.ts" }),
  );
  expect(result.status, outputTail(result)).toBe(1);
});

test("M0-01/AC-L3 the gate fails in one line when git lists too many files (sad path, #198)", () => {
  const repo = gateOnlyRepo([]);
  // Over git's 1 MiB of output from Node: what an unignored node_modules looks like to `git ls-files`.
  mkdirSync(join(repo, "build"));
  for (let index = 0; index < 12_000; index++)
    writeFileSync(join(repo, "build", `${"x".repeat(100)}-${String(index)}`), "");

  const human = pnpm(repo, ["check:layout"]);
  const json = pnpm(repo, ["check:layout", "--format=json"]);

  expect(human.status, outputTail(human)).toBe(1);
  expect(human.stdout + human.stderr, outputTail(human)).toMatch(/^✖ .*git ls-files.*\.gitignore.*\n$/);
  expect(json.status, outputTail(json)).toBe(1);
  const lines = jsonLines(json.stdout);
  expect(lines, outputTail(json)).toEqual([expect.objectContaining({ level: "error", event: "layout.failed" })]);
  expect(lines[0]?.error).toMatch(/git ls-files.*\.gitignore/);
  expect(json.stderr, outputTail(json)).toBe("");
});

test("M0-01/AC5 pnpm new creates files that pass the gate", () => {
  const repo = repoCopy();
  const runs: [string[], string][] = [
    [["feature", "apps/server", "claims"], "apps/server/src/claims/index.ts"],
    [["route", "apps/server", "claims", "create-claim"], "apps/server/src/claims/transport/create-claim.route.ts"],
    [["tool", "apps/server", "claims", "claim"], "apps/server/src/claims/transport/claim.tool.ts"],
    [["feature", "packages/cli", "sessions"], "packages/cli/src/sessions/index.ts"],
    [["command", "packages/cli", "sessions", "status"], "packages/cli/src/sessions/transport/status.command.ts"],
    [["migration", "create_claims"], "apps/server/migrations/0008_create_claims.sql"],
    [["migration", "add_claim_lease"], "apps/server/migrations/0009_add_claim_lease.sql"],
    [["module", "packages/example"], "packages/example/src/index.ts"],
  ];

  for (const [args, created] of runs) {
    const result = pnpm(repo, ["new", ...args]);
    expect(result.status, outputTail(result)).toBe(0);
    expect(result.stdout.split("\n")).toContain(created);
    expect(existsSync(join(repo, created)), created).toBe(true);
  }

  const check = pnpm(repo, ["check:layout"]);
  expect(check.status, outputTail(check)).toBe(0);
  expect(readFileSync(join(repo, "tsconfig.json"), "utf8")).toContain('{ "path": "packages/example" }');
});

test("M0-01/AC6 pnpm new refuses bad input", () => {
  const repo = repoCopy();

  for (const args of [
    ["feature", "apps/server", "Claims"],
    ["route", "apps/server", "no-such-feature", "x"],
    ["feature", "apps/server", "utils"],
    ["toString"],
  ]) {
    const result = pnpm(repo, ["new", ...args]);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
  }
  expect(existsSync(join(repo, "apps/server/src/Claims"))).toBe(false);
  expect(existsSync(join(repo, "apps/server/src/no-such-feature"))).toBe(false);
  expect(existsSync(join(repo, "apps/server/src/utils"))).toBe(false);
});

test("M0-01/AC8 CI runs the gate on every PR", () => {
  const workflows = join(repoRoot, ".github/workflows");
  const lint = spawnSync("actionlint", [], { cwd: repoRoot, encoding: "utf8" });
  expect(lint.error, "actionlint must be on PATH").toBeUndefined();
  expect(lint.status, lint.stdout).toBe(0);

  expect(readdirSync(workflows)).toEqual(expect.arrayContaining(["layout.yml", "test.yml", "acceptance.yml"]));
  const layout = parse(readFileSync(join(workflows, "layout.yml"), "utf8")) as {
    on: Record<string, Record<string, unknown> | null>;
    jobs: Record<string, { steps: { run?: string }[] }>;
  };
  expect(Object.keys(layout.on)).toEqual(expect.arrayContaining(["pull_request", "push"]));
  for (const trigger of ["pull_request", "push"]) {
    expect(layout.on[trigger] ?? {}).not.toHaveProperty("paths");
    expect(layout.on[trigger] ?? {}).not.toHaveProperty("paths-ignore");
  }
  const runs = Object.values(layout.jobs).flatMap((job) => job.steps.map((step) => step.run ?? ""));
  expect(runs.some((run) => run.includes("pnpm check:layout"))).toBe(true);
});
