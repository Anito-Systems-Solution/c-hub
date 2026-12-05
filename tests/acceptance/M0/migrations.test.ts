import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { jsonLines, pnpm, repoRoot } from "./repo-fixture.js";

const DIR = "apps/server/migrations";
const DROP_NAME = "ALTER TABLE people DROP COLUMN name;\n";

const run = (cwd: string, args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
const commit = (cwd: string, message: string) => {
  run(cwd, ["add", "-A"]);
  run(cwd, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message]);
};

/**
 * A temporary git repo with the gate, a release `v0.0.1` holding 0001 and 0002, and a branch commit that writes
 * (or, for null, deletes) the given migrations.
 */
function migrationsRepo(changes: Record<string, string | null>): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-migrations-"));
  for (const path of ["package.json", "scripts/check-migrations.mjs", "scripts/log.mjs"]) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(dir, path));
  }
  mkdirSync(join(dir, DIR), { recursive: true });
  writeFileSync(join(dir, DIR, "0001_enable_extensions.sql"), "CREATE EXTENSION IF NOT EXISTS pg_trgm;\n");
  writeFileSync(join(dir, DIR, "0002_add_people.sql"), "CREATE TABLE people (id int, name text);\n");
  run(dir, ["init", "-q"]);
  commit(dir, "release");
  run(dir, ["tag", "v0.0.1"]);
  for (const [name, content] of Object.entries(changes)) {
    if (content === null) rmSync(join(dir, DIR, name));
    else writeFileSync(join(dir, DIR, name), content);
  }
  commit(dir, "branch");
  return dir;
}

function checkMigrations(cwd: string, base = "v0.0.1") {
  const result = pnpm(cwd, ["check:migrations", "--base", base, "--format=json"]);
  const lines = jsonLines(result.stdout);
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    lines,
    violations: lines
      .filter((line) => line.event === "migrations.violation")
      .map(({ reason, file }) => ({ reason, file })),
  };
}

test("M0-05/AC8 the real repo passes against main", () => {
  // origin/main, as the CI migrations job uses: a PR checkout has no local main branch.
  const result = checkMigrations(repoRoot, "origin/main");

  expect(result.status, result.output).toBe(0);
  expect(result.lines).toEqual([expect.objectContaining({ event: "migrations.checked", violations: 0 })]);
});

test("M0-05/AC8 a destructive migration without a contract header fails", () => {
  const result = checkMigrations(migrationsRepo({ "0003_drop_people_name.sql": DROP_NAME }));

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([
    { reason: "destructive-without-contract", file: `${DIR}/0003_drop_people_name.sql` },
  ]);
});

test.each([
  ["DROP without COLUMN", "ALTER TABLE people DROP name;"],
  ["ALTER without COLUMN", "ALTER TABLE people ALTER name TYPE varchar(80);"],
  ["ADD without COLUMN", "ALTER TABLE people ADD nickname text NOT NULL;"],
])("M0-05/AC8 %s is still destructive", (_form, sql) => {
  const result = checkMigrations(migrationsRepo({ "0003_change_people.sql": `${sql}\n` }));

  expect(result.violations).toEqual([
    { reason: "destructive-without-contract", file: `${DIR}/0003_change_people.sql` },
  ]);
});

test("M0-05/AC8 a contract of an unreleased expand migration fails", () => {
  const sql = `-- chub:contract-of 0004\n${DROP_NAME}`;
  const result = checkMigrations(migrationsRepo({ "0003_drop_people_name.sql": sql }));

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([{ reason: "contract-too-early", file: `${DIR}/0003_drop_people_name.sql` }]);
});

test("M0-05/AC8 editing or deleting a released migration fails", () => {
  const edited = checkMigrations(migrationsRepo({ "0002_add_people.sql": "CREATE TABLE people (id int);\n" }));
  expect(edited.status).toBe(1);
  expect(edited.violations).toEqual([{ reason: "migration-edited", file: `${DIR}/0002_add_people.sql` }]);

  const deleted = checkMigrations(migrationsRepo({ "0002_add_people.sql": null }));
  expect(deleted.status).toBe(1);
  expect(deleted.violations).toEqual([{ reason: "migration-edited", file: `${DIR}/0002_add_people.sql` }]);
});

test("M0-05/AC8 a contract of a released expand migration passes", () => {
  const sql = `-- chub:contract-of 0002\n${DROP_NAME}`;
  const result = checkMigrations(migrationsRepo({ "0003_drop_people_name.sql": sql }));

  expect(result.status, result.output).toBe(0);
  expect(result.lines).toEqual([expect.objectContaining({ event: "migrations.checked", files: 1, violations: 0 })]);
});

test("M0-05/AC8 destructive words in comments and strings are ignored", () => {
  const sql = [
    "-- DROP TABLE people;",
    "/* TRUNCATE people; */",
    "COMMENT ON TABLE people IS 'we never RENAME or DROP COLUMN here';",
    "ALTER TABLE people ADD COLUMN nickname text NOT NULL DEFAULT '';",
    "ALTER TABLE people ADD CONSTRAINT people_name_present CHECK (name IS NOT NULL);",
    "ALTER TYPE mood ADD VALUE 'calm';",
    "ALTER TABLE people ALTER COLUMN nickname DROP DEFAULT;",
    "",
  ].join("\n");
  const result = checkMigrations(migrationsRepo({ "0003_add_people_nickname.sql": sql }));

  expect(result.status, result.output).toBe(0);
});

test("M0-05/AC8 badly named or numbered migrations fail", () => {
  const create = "CREATE TABLE teams (id int);\n";
  const result = checkMigrations(
    migrationsRepo({ "0003_AddTeams.sql": create, "0005_add_rooms.sql": create, "0002_add_desks.sql": create }),
  );

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([
    { reason: "bad-migration-name", file: `${DIR}/0002_add_desks.sql` },
    { reason: "bad-migration-name", file: `${DIR}/0003_AddTeams.sql` },
    { reason: "bad-migration-name", file: `${DIR}/0005_add_rooms.sql` },
  ]);
});

test("M0-05/AC8 CI runs the gate against the base branch", () => {
  const workflow = parse(readFileSync(join(repoRoot, ".github/workflows/quality.yml"), "utf8")) as {
    jobs: Record<string, { steps: { run?: string; with?: Record<string, unknown> }[] }>;
  };
  const steps = workflow.jobs.migrations?.steps ?? [];

  expect(steps.map((step) => step.run ?? "").join("\n")).toContain("pnpm check:migrations --base");
  expect(steps[0]?.with?.["fetch-depth"]).toBe(0);
});
