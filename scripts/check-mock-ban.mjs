#!/usr/bin/env node
// The part of the mock ban Ruff can't express (CODING_STANDARDS.md, Testing and TDD):
// a Python function that takes pytest's `monkeypatch` fixture. Usage: node scripts/check-mock-ban.mjs <path>...
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const definition = /^[ \t]*(?:async[ \t]+)?def[ \t]+(\w+)[ \t]*\(([^)]*)\)/gm;

function pythonFiles(path) {
  if (!statSync(path).isDirectory()) return path.endsWith(".py") ? [path] : [];
  const names = readdirSync(path).filter((name) => !name.startsWith(".") && name !== "node_modules");
  return names.flatMap((name) => pythonFiles(join(path, name)));
}

function findings(file) {
  const source = readFileSync(file, "utf8");
  return [...source.matchAll(definition)]
    .filter(([, , params]) => /(^|[\s,(*])monkeypatch\b/.test(params))
    .map((match) => {
      const line = source.slice(0, match.index).split("\n").length;
      return `${file}:${String(line)}: \`${match[1]}\` takes \`monkeypatch\`; no mocks, test against the real system`;
    });
}

const reported = process.argv.slice(2).flatMap(pythonFiles).flatMap(findings);
for (const line of reported) console.log(line);
process.exitCode = reported.length > 0 ? 1 : 0;
