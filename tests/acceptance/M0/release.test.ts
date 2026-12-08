import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConventionalCommits } from "release-please/build/src/commit.js";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { commit, releasePullRequest, rootStrategy } from "./release-fixture.js";
import { jsonLines, pnpm, repoRoot } from "./repo-fixture.js";

const milestoneCommit = readFileSync(join(repoRoot, "tests/fixtures/gates/release/milestone-commit.txt"), "utf8");

/** The bullet entries under one `### <section>` heading of rendered release notes. */
function entries(notes: string, section: string): string[] {
  const body = notes.split(`### ${section}\n`)[1]?.split("\n### ")[0] ?? "";
  return body.split("\n").filter((line) => line.startsWith("* "));
}

test("M0-03/AC1 a Conventional PR title passes", () => {
  const result = pnpm(repoRoot, ["check:pr-title", "feat(server): sign in with GitHub"]);
  const lines = jsonLines(result.stdout);

  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(lines).toEqual([expect.objectContaining({ event: "pr_title.checked", valid: true })]);
  expect(lines.some((line) => line.level === "error")).toBe(false);
});

test("M0-03/AC2 a non-Conventional PR title fails", () => {
  const cases = [
    { title: "Added login stuff", rule: "type-empty" },
    { title: "feat: ", rule: "subject-empty" },
  ];
  for (const { title, rule } of cases) {
    const result = pnpm(repoRoot, ["check:pr-title", title]);
    const rejected = jsonLines(result.stdout).find((line) => line.event === "pr_title.rejected");

    expect(result.status, title).toBe(1);
    expect(rejected).toMatchObject({ level: "error", valid: false, title });
    expect(rejected?.rules).toContain(rule);
    expect(rejected?.example).toMatch(/^[a-z]+\([a-z-]+\): \S/);
    expect(result.stderr).toContain(`Example: "${String(rejected?.example)}"`);
  }
});

test("M0-03/AC3 one squash commit yields one changelog entry per Ticket", async () => {
  const parsed = parseConventionalCommits([commit(milestoneCommit)]);
  expect(parsed.map(({ type, scope, bareMessage }) => `${type}(${scope ?? ""}): ${bareMessage}`)).toEqual([
    "feat(m0): foundations",
    "feat(server): health endpoint (#12)",
    "fix(cli): login timeout message (#15)",
    "feat(web): sign-in shell (#14)",
  ]);

  const { strategy } = await rootStrategy();
  const notes = (await releasePullRequest(strategy, [commit(milestoneCommit)])).body.notes();
  const features = entries(notes, "Features");
  expect(features).toHaveLength(3);
  for (const [index, text] of ["foundations", "health endpoint", "sign-in shell"].entries())
    expect(features[index]).toContain(text);
  expect(entries(notes, "Bug Fixes")).toEqual([expect.stringContaining("login timeout message")]);
});

test("M0-03/AC4 the first release is v0.0.1 and pre-1.0 bumps stay small", async () => {
  const { manifest, strategy } = await rootStrategy();
  const version = async (message: string, latest?: string): Promise<string> =>
    (await releasePullRequest(strategy, [commit(message)], latest)).version?.toString() ?? "";

  const first = await releasePullRequest(strategy, [commit("feat: first feature")]);
  expect(manifest.releasedVersions).toEqual({});
  expect(first.version?.toString()).toBe("0.0.1");
  expect(await version("feat: another feature", "0.0.1")).toBe("0.0.2");
  expect(await version("fix: a bug", "0.0.1")).toBe("0.0.2");
  expect(await version("feat!: a breaking change", "0.0.1")).toBe("0.1.0");

  const paths = first.updates.map((update) => update.path);
  expect(paths).toEqual(
    expect.arrayContaining(["package.json", "packages/cli/package.json", "workers/graph/pyproject.toml"]),
  );
});

interface Workflow {
  on: Record<string, { types?: string[]; branches?: string[]; paths?: string[] } | null>;
  jobs: Record<string, { steps?: { uses?: string }[] }>;
}

const workflow = (name: string): Workflow =>
  parse(readFileSync(join(repoRoot, ".github/workflows", name), "utf8")) as Workflow;

test("M0-03/AC5 the workflows are wired correctly", () => {
  const files = [".github/workflows/pr-title.yml", ".github/workflows/release-please.yml"];
  const lint = spawnSync("actionlint", files, { cwd: repoRoot, encoding: "utf8" });
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const prTitle = workflow("pr-title.yml");
  expect(Object.keys(prTitle.on)).toEqual(["pull_request"]);
  expect(prTitle.on.pull_request).toEqual({ types: ["opened", "edited", "synchronize", "reopened"] });

  const release = workflow("release-please.yml");
  expect(release.on).toEqual({ push: { branches: ["main"] } });

  const uses = [prTitle, release].flatMap((file) =>
    Object.values(file.jobs).flatMap((job) => (job.steps ?? []).flatMap((step) => (step.uses ? [step.uses] : []))),
  );
  expect(uses).toContainEqual(expect.stringMatching(/^googleapis\/release-please-action@/));
  for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);

  const prTitleSource = readFileSync(join(repoRoot, files[0] ?? ""), "utf8");
  expect(prTitleSource).not.toMatch(/run:.*\$\{\{\s*github\.event\.pull_request\.title/);
});
