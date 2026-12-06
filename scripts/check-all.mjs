#!/usr/bin/env node
// `pnpm check:all`: every CI check on a PR, one command, in CI's order (#302), so an Agent finds a red check before
// it opens the PR. Stops at the first failure, names it and says how to resume from it. The PR title check is left
// out: it needs the title (`pnpm check:pr-title "<title>"`). tests/acceptance/M0/autopilot-failure.test.ts keeps this
// list in step with the PR workflows.
// Usage: node scripts/check-all.mjs [--base <ref>] [--from <check>] [--list]
//   --base  the branch the PR merges into, for the migrations and map gates (default origin/main)
//   --from  skip the checks before this one, to resume after a fix
//   --list  print the checks and their commands, run nothing
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

/** [name, command] in CI's order: quality.yml's jobs, then layout, lifted, test, test-python, acceptance. */
const CHECKS = [
  ["format", "pnpm format:check"],
  ["build", "pnpm build"],
  ["lint", "pnpm lint"],
  ["typecheck", "pnpm typecheck"],
  ["duplicates", "pnpm dup"],
  ["unused", "pnpm knip"],
  ["dependencies", "pnpm deps"],
  ["python-lint", "pnpm py:lint"],
  ["python-types", "pnpm py:type"],
  ["migrations", 'pnpm check:migrations --base "$BASE"'],
  ["map", 'pnpm check:map --base "$BASE"'],
  ["agents", "pnpm check:agents"],
  ["layout", "pnpm check:layout"],
  ["lifted", "pnpm check:lifted"],
  ["test", "pnpm test"],
  ["test-python", "pnpm py:test"],
  ["acceptance", "pnpm test:acceptance"],
];

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { base: { type: "string", default: "origin/main" }, from: { type: "string" }, list: { type: "boolean" } },
  });
  const start = values.from === undefined ? 0 : CHECKS.findIndex(([name]) => name === values.from);
  if (start === -1) {
    console.error(`check:all: no check named "${values.from}"; one of: ${CHECKS.map(([name]) => name).join(", ")}`);
    return 2;
  }
  if (values.list) {
    for (const [name, command] of CHECKS) console.log(`${name}\t${command}`);
    return 0;
  }
  for (const [name, command] of CHECKS.slice(start)) {
    console.error(`\ncheck:all: ${name} (${command})`);
    const result = spawnSync(command, { shell: true, stdio: "inherit", env: { ...process.env, BASE: values.base } });
    if (result.status !== 0) {
      console.error(`\ncheck:all: ${name} failed. Fix it, then: pnpm check:all --base ${values.base} --from ${name}`);
      return 1;
    }
  }
  console.error(`\ncheck:all: all ${CHECKS.length - start} checks passed.`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
