import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const FIXTURES = join(repoRoot, "tests/fixtures/gates/ci-duration");

function ciDuration(fixture: string) {
  const summary = join(mkdtempSync(join(tmpdir(), "chub-ci-duration-")), "summary.md");
  const result = spawnSync("node", ["scripts/ci-duration.mjs", "--jobs-file", join(FIXTURES, fixture)], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
  });
  const event = jsonLines(result.stdout).find((line) => line.event === "ci.duration");
  return { status: result.status, stdout: result.stdout, event, summary: readFileSync(summary, "utf8") };
}

test("M0-13/AC8 PR checks stay under 15 minutes", () => {
  const under = ciDuration("under-budget.json");
  expect(under.status).toBe(0);
  expect(under.event).toMatchObject({
    minutes: 9.3,
    slowest: [
      { name: "acceptance", minutes: 9 },
      { name: "unit", minutes: 5 },
      { name: "lint", minutes: 2 },
    ],
  });
  expect(under.stdout).not.toContain("::warning");
  expect(under.summary).toContain("## ci.duration");
  expect(under.summary).toContain("9.3 min");
  expect(under.summary).toContain("| acceptance | 9 |");

  const over = ciDuration("over-budget.json");
  expect(over.status).toBe(0);
  expect(over.event).toMatchObject({
    minutes: 19,
    slowest: [{ name: "acceptance", minutes: 18 }, { name: "unit" }, { name: "lint" }],
  });
  expect(over.stdout).toContain("::warning title=ci.over_budget::");
  expect(over.summary).toContain("19 min");
  expect(over.summary).toContain("over the 15-minute budget");
});
