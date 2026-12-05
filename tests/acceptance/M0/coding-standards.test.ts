import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { repoRoot } from "./repo-fixture.js";

const read = (path: string): string => readFileSync(join(repoRoot, path), "utf8");

/** The Markdown from the `## ` heading that starts with `heading` up to the next `## ` heading. */
function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n## ${heading}`);
  expect(start, `heading "## ${heading}"`).toBeGreaterThan(-1);
  const end = markdown.indexOf("\n## ", start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
}

/** The table row whose first cell is the bold `practice`. */
function row(table: string, practice: string): string {
  const line = table.split("\n").find((candidate) => candidate.startsWith(`| **${practice}** |`));
  expect(line, `row "${practice}"`).toBeDefined();
  return line ?? "";
}

// Bug #179: reviewers kept flagging Project Scripts for missing `CHUB_E_*` codes and correlation ids,
// because the standard never said whether those rules reach `scripts/`.
test("#179 CODING_STANDARDS scopes CHUB_E_* codes and correlation ids to the product modules", () => {
  const standards = read("CODING_STANDARDS.md");
  const practices = section(standards, "3. Practical coding rules");

  const product = row(practices, "Logging and errors");
  for (const folder of ["`apps/`", "`packages/`", "`workers/`"]) expect(product, folder).toContain(folder);

  const scripts = row(practices, "Logging in Project Scripts");
  expect(scripts).toContain("`scripts/`");
  expect(scripts).toMatch(/plain one-line errors/);
  expect(scripts).toMatch(/JSON lines with `level` and `event`/);
  expect(scripts).toMatch(/`CHUB_E_\*` codes and correlation ids apply only to the product modules/);

  expect(section(standards, "6. Definition of done")).toMatch(/in the product modules `CHUB_E_\*` codes/);

  const logging = section(read("docs/agents/verification.md"), "4. Logging and errors");
  expect(logging).toMatch(/Project Scripts .*CODING_STANDARDS\.md.* §3/);
});
