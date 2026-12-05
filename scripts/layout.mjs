#!/usr/bin/env node
// The layout gate (ADR 0010). `check` fails on misplaced or badly named files; `print` shows the allowed tree.
// Usage: node scripts/layout.mjs check [--format=json] | print
import { ListFilesError, checkPath, compile, listFiles, nearestPatterns, readConfig } from "./layout-rules.mjs";
import { log } from "./log.mjs";

const root = process.cwd();
const [command, ...flags] = process.argv.slice(2);
const isJson = flags.includes("--format=json");

function check() {
  const compiled = compile(readConfig(root));
  let files;
  try {
    files = listFiles(root);
  } catch (error) {
    if (!(error instanceof ListFilesError)) throw error;
    if (isJson) log.error("layout.failed", { error: error.message });
    else console.log(`✖ ${error.message}`);
    return 1;
  }
  const violations = files
    .map((path) => ({ path, reason: checkPath(compiled, path) }))
    .filter((violation) => violation.reason !== null);

  for (const { path, reason } of violations) {
    if (isJson) {
      log.error("layout.violation", { path, reason, nearest: nearestPatterns(compiled, path) });
    } else {
      console.log(`✖ ${path}: ${reason}`);
      console.log(`  nearest allowed: ${nearestPatterns(compiled, path).join(" · ")}`);
    }
  }
  if (isJson)
    log[violations.length ? "error" : "info"]("layout.checked", { files: files.length, violations: violations.length });
  else if (violations.length)
    console.log(
      `\n${violations.length} of ${files.length} files break the layout. Run \`pnpm layout\` to see where files go.`,
    );
  else console.log(`✔ ${files.length} files match the layout.`);
  return violations.length ? 1 : 0;
}

function print() {
  const { patterns, modules } = readConfig(root);
  const groups = new Map();
  for (const entry of patterns) {
    const slash = entry.pattern.indexOf("/");
    const group = slash === -1 ? "(root)" : `${entry.pattern.slice(0, slash)}/`;
    groups.set(group, [...(groups.get(group) ?? []), entry]);
  }
  const width = Math.min(48, Math.max(...patterns.map((entry) => entry.pattern.length)));
  for (const [group, entries] of groups) {
    console.log(group === "<module>/" ? `<module>/  (one of: ${modules.join(", ")})` : group);
    for (const entry of entries) console.log(`  ${entry.pattern.padEnd(width)}  ${entry.purpose}`);
    console.log("");
  }
  return 0;
}

const commands = { check, print };
// exitCode rather than exit(), so stdout piped on macOS is flushed in full.
if (Object.hasOwn(commands, command ?? "")) process.exitCode = commands[command]();
else {
  console.error(`Unknown command "${command ?? ""}". Usage: layout.mjs check [--format=json] | print`);
  process.exitCode = 1;
}
