#!/usr/bin/env node
// The PR title gate (ADR 0005): a PR title must be a Conventional Commit, because it becomes the squash commit
// that release-please reads. Lints the title with commitlint and the repo's commitlint.config.js.
// Usage: node scripts/check-pr-title.mjs "<title>"   (CI passes the title through an env var, never inline)
import load from "@commitlint/load";
import lint from "@commitlint/lint";

const example = "feat(server): sign in with GitHub";

const log = (level, event, fields) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), level, module: "scripts", event, ...fields }));

async function check(title) {
  const config = await load({}, { cwd: process.cwd() });
  const options = config.parserPreset ? { parserOpts: config.parserPreset.parserOpts } : {};
  const result = await lint(title, config.rules, options);
  if (result.valid) {
    log("info", "pr_title.checked", { valid: true });
    return 0;
  }
  const rules = result.errors.map((error) => error.name);
  log("error", "pr_title.rejected", {
    valid: false,
    title,
    rules,
    errors: result.errors.map((error) => error.message),
    example,
  });
  console.error(`✖ PR title isn't a Conventional Commit (${rules.join(", ")}). Example: "${example}"`);
  return 1;
}

const title = process.argv[2];
if (title === undefined) {
  console.error('Usage: check-pr-title.mjs "<title>"');
  process.exitCode = 1;
} else {
  // exitCode rather than exit(), so stdout piped on macOS is flushed in full.
  process.exitCode = await check(title);
}
