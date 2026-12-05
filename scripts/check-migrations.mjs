#!/usr/bin/env node
// The migrations gate (expand/contract): migrations already on the base are append-only, new ones are named
// NNNN_verb_object.sql with the next free number, and a destructive statement needs a `-- chub:contract-of NNNN`
// header naming an expand migration that is already in the latest released tag.
// Usage: node scripts/check-migrations.mjs --base <ref> [--format=json]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

const args = process.argv.slice(2);
const isJson = args.includes("--format=json");
const baseIndex = args.indexOf("--base");
const base = baseIndex >= 0 ? args[baseIndex + 1] : undefined;
const DIR = "apps/server/migrations";
const NAME = /^[0-9]{4}_[a-z0-9]+(_[a-z0-9]+)+\.sql$/;
const CONTRACT = /^--\s*chub:contract-of\s+(\S+)\s*$/m;
// Matched on SQL with comments, string literals and quoted identifiers stripped, case-insensitive.
// An ALTER TABLE action starts after the table name or after a comma; Postgres makes the COLUMN keyword optional.
const ACTION = String.raw`(?<=(?:,|\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?[\w.]+\s*\*?)\s*)`;
const ADD_COLUMN = new RegExp(
  String.raw`${ACTION}ADD\s+(?!CONSTRAINT\b|PRIMARY\b|UNIQUE\b|CHECK\b|FOREIGN\b|EXCLUDE\b)(?:COLUMN\s+)?([^,;]*)`,
  "gi",
);
const DESTRUCTIVE = [
  ["DROP TABLE", /\bDROP\s+TABLE\b/i],
  ["DROP COLUMN", new RegExp(String.raw`${ACTION}DROP\s+(?!CONSTRAINT\b)`, "i")],
  ["RENAME", /\bRENAME\b/i],
  ["ALTER COLUMN TYPE", new RegExp(String.raw`${ACTION}ALTER\s+(?:COLUMN\s+)?\w+\s+(?:SET\s+DATA\s+)?TYPE\b`, "i")],
  ["SET NOT NULL", /\bSET\s+NOT\s+NULL\b/i],
  ["DROP CONSTRAINT", /\bDROP\s+CONSTRAINT\b/i],
  ["TRUNCATE", /\bTRUNCATE\b/i],
];
const LEXEMES = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|\$(\w*)\$[\s\S]*?\$\1\$/g;

const log = (level, event, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", event, ...fields }));

const git = (gitArgs) => execFileSync("git", gitArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Migration file names in `ref`'s tree, or [] when the folder isn't there. */
function namesInTree(ref) {
  return git(["ls-tree", "--name-only", ref, "--", `${DIR}/`])
    .split("\n")
    .filter((path) => path.endsWith(".sql"))
    .map((path) => basename(path));
}

/** The newest `v*` tag by version sort, or undefined before the first release. */
function latestRelease() {
  return git(["tag", "--list", "v*", "--sort=-v:refname"]).split("\n")[0] || undefined;
}

/** SQL with comments removed and literals reduced to placeholders, so only real statements are matched. */
function stripSql(sql) {
  return sql.replace(LEXEMES, (lexeme) => {
    if (lexeme.startsWith("'") || lexeme.startsWith("$")) return "''";
    return lexeme.startsWith('"') ? "_q" : " ";
  });
}

function destructiveStatements(sql) {
  const code = stripSql(sql);
  const found = DESTRUCTIVE.filter(([, pattern]) => pattern.test(code)).map(([statement]) => statement);
  const added = [...code.matchAll(ADD_COLUMN)].map((match) => match[1]);
  if (added.some((column) => /\bNOT\s+NULL\b/i.test(column) && !/\bDEFAULT\b/i.test(column)))
    found.push("ADD COLUMN NOT NULL without DEFAULT");
  return found;
}

function checkEdited(baseRef, baseNames) {
  return baseNames
    .filter((name) => {
      const path = join(DIR, name);
      return !existsSync(path) || readFileSync(path, "utf8") !== git(["show", `${baseRef}:${path}`]);
    })
    .map((name) => ({ reason: "migration-edited", file: join(DIR, name) }));
}

/** New numbers continue the base's run with no gaps or duplicates; a misnumbered file doesn't use up a number. */
function checkNames(baseNames, newNames) {
  let next = Math.max(0, ...baseNames.map((name) => Number.parseInt(name, 10) || 0)) + 1;
  return newNames.flatMap((name) => {
    const expected = `${String(next).padStart(4, "0")}_verb_object.sql`;
    const numbered = Number.parseInt(name, 10) === next;
    if (numbered) next += 1;
    if (numbered && NAME.test(name)) return [];
    return [{ reason: "bad-migration-name", file: join(DIR, name), expected }];
  });
}

function checkContent(name, released) {
  const file = join(DIR, name);
  const sql = readFileSync(file, "utf8");
  const contractOf = CONTRACT.exec(sql)?.[1];
  if (contractOf === undefined) {
    return destructiveStatements(sql).map((statement) => ({ reason: "destructive-without-contract", file, statement }));
  }
  if (released.some((releasedName) => releasedName.startsWith(`${contractOf}_`))) return [];
  return [{ reason: "contract-too-early", file, contractOf, release: latestRelease() ?? "none" }];
}

function describe(violation) {
  const { reason, file, ...details } = violation;
  const extras = Object.entries(details).map(([key, value]) => `${key}: ${String(value)}`);
  return `✖ ${file}: ${reason}${extras.length > 0 ? ` (${extras.join(", ")})` : ""}`;
}

function report(violations, files) {
  for (const violation of violations) {
    if (isJson) log("error", "migrations.violation", violation);
    else console.log(describe(violation));
  }
  const summary = { files, violations: violations.length };
  if (isJson) log(violations.length > 0 ? "error" : "info", "migrations.checked", summary);
  else console.log(`migrations: ${summary.files} files, ${summary.violations} violations`);
  return violations.length > 0 ? 1 : 0;
}

function check() {
  const mergeBase = spawnSync("git", ["merge-base", base ?? "", "HEAD"], { encoding: "utf8" });
  if (mergeBase.status !== 0) {
    const fields = { reason: "unknown-base", base: base ?? null, error: mergeBase.stderr.trim() };
    if (isJson) log("error", "migrations.failed", fields);
    else console.log(`✖ unknown base ${String(base)}: pass --base <ref> (${fields.error})`);
    return 1;
  }
  const baseRef = mergeBase.stdout.trim();
  const baseNames = namesInTree(baseRef);
  const current = existsSync(DIR) ? readdirSync(DIR).filter((name) => name.endsWith(".sql")) : [];
  const newNames = current.filter((name) => !baseNames.includes(name)).sort();
  const release = latestRelease();
  const released = release ? namesInTree(release) : [];
  const edited = checkEdited(baseRef, baseNames);
  const violations = [
    ...edited,
    ...checkNames(baseNames, newNames),
    ...newNames.flatMap((name) => checkContent(name, released)),
  ];
  return report(violations, newNames.length + edited.length);
}

// exitCode rather than exit(), so stdout piped on macOS is flushed in full.
process.exitCode = check();
