// #227: every PR title the autopilot's scripts and workflows open must pass the PR title gate (ADR 0005), or the PR
// can never merge (sync PR #225 was titled `Sync main into …`). Each place that opens a PR is listed here with the
// titles it makes; a new place fails the first scenario until it is listed and its titles are checked.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { jsonLines, readRepoFile, repoRoot } from "./repo-fixture.js";

const recordings = join(repoRoot, "tests/fixtures/recorded/github/autopilot");
const OPEN_SPECS_PATH = "issues?state=open&labels=spec&per_page=100";

/** Each file that opens a PR: the sweep's sync PR, the re-recorded cassettes, and the Ticket PR. */
const PR_OPENERS = [
  "scripts/autopilot-sweep-actions.mjs",
  ".github/workflows/record-fixtures.yml",
  ".github/workflows/autopilot-ticket.yml",
];
const OPENS_A_PR = [/\bgh pr create\b/, /["']pr["'],\s*["']create["']/, /["']POST["'],\s*[`"']pulls\b/];

/** The PR title gate's verdict on `title`: its exit status, its one log line, and what it told the person. */
function checkPrTitle(title: string) {
  const result = spawnSync("node", ["scripts/check-pr-title.mjs", title], { cwd: repoRoot, encoding: "utf8" });
  const lines = jsonLines(result.stdout);
  expect(lines, result.stdout).toHaveLength(1);
  return { title, status: result.status, log: lines[0], stderr: result.stderr };
}

const expectAllPass = (titles: string[]) => {
  expect(titles.length).toBeGreaterThan(0);
  for (const title of titles) {
    const verdict = checkPrTitle(title);
    expect(verdict, title).toMatchObject({ status: 0, log: { level: "info", event: "pr_title.checked", valid: true } });
  }
};

function filesUnder(dir: string, extensions: string[]): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => extensions.some((extension) => name.endsWith(extension)))
    .map((name) => `${dir}/${name}`);
}

type Recording = Record<string, { status: number; body: unknown }>;
const readRecording = (name: string) => JSON.parse(readFileSync(join(recordings, name), "utf8")) as Recording;

interface Spec {
  milestone: { number: number; title: string };
}

/**
 * A milestone's integration branch, as working-on-tickets.md names it (`M0 Foundations` → `milestone/M0-foundations`).
 * Written out here rather than imported, so the scenario checks the sweep's branch against the documented name instead
 * of against itself.
 */
function integrationBranchOf(title: string): string {
  const [id = "", ...words] = title.split(" ");
  const slug = words
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `milestone/${id}-${slug}`;
}

/** The sweep's recorded "main is ahead" state, moved to `spec`, so the sweep plans a sync PR into its branch. */
function syncNeededFor(spec: Spec, dir: string): string {
  const recording = readRecording("sweep-sync-needed.json");
  const m0 = "milestone/M0-foundations";
  const [m0Spec] = recording[OPEN_SPECS_PATH]?.body as Spec[];
  const moved: Recording = { [OPEN_SPECS_PATH]: { status: 200, body: [{ ...m0Spec, milestone: spec.milestone }] } };
  for (const [path, response] of Object.entries(recording)) {
    if (path !== OPEN_SPECS_PATH) moved[path.replace(m0, integrationBranchOf(spec.milestone.title))] = response;
  }
  const file = join(dir, `sweep-${String(spec.milestone.number)}.json`);
  writeFileSync(file, JSON.stringify(moved));
  return file;
}

function sweepPlan(file: string) {
  const args = ["scripts/autopilot.mjs", "sweep", "--dry-run", "--now", "2026-12-05T16:30:00Z", "--from", file];
  const result = spawnSync("node", args, {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, AUTOPILOT_OWNER: "", GITHUB_RUN_ID: "1" },
  });
  expect(result.status, result.stderr).toBe(0);
  expect(jsonLines(result.stderr).filter((line) => line.level === "error")).toEqual([]);
  return (JSON.parse(result.stdout) as { actions: { type: string; base?: string; title?: string }[] }).actions;
}

/** The `run` script of the workflow step called `name`. */
function stepScript(workflow: string, name: string): string {
  const parsed = parse(readRepoFile(workflow)) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
  };
  const steps = Object.values(parsed.jobs).flatMap((job) => job.steps);
  return steps.find((step) => step.name === name)?.run ?? "";
}

test("#227/AC1 every place that opens a PR is checked for its title", () => {
  const sources = [...filesUnder("scripts", [".mjs", ".sh"]), ...filesUnder(".github/workflows", [".yml", ".yaml"])];
  const openers = sources.filter((path) => OPENS_A_PR.some((pattern) => pattern.test(readRepoFile(path))));
  expect(openers.sort()).toEqual([...PR_OPENERS].sort());
});

test("#227/AC2 every milestone's sync PR title passes the PR title gate", () => {
  const specs = readRecording("select-frontier.json")[OPEN_SPECS_PATH]?.body as Spec[];
  expect(specs.length).toBe(12);
  const dir = mkdtempSync(join(tmpdir(), "chub-pr-titles-"));
  const titles = specs.map((spec) => {
    const syncs = sweepPlan(syncNeededFor(spec, dir)).filter((action) => action.type === "sync-pr");
    expect(syncs, spec.milestone.title).toHaveLength(1);
    expect(syncs[0]?.base).toBe(integrationBranchOf(spec.milestone.title));
    return syncs[0]?.title ?? "";
  });
  expectAllPass(titles);
});

test("#227/AC3 the re-recorded cassettes' PR title passes the PR title gate for every suite", () => {
  const script = stepScript(".github/workflows/record-fixtures.yml", "Open the PR");
  const template = /--title "([^"]+)"/.exec(script)?.[1] ?? "";
  expect(template).toContain("${SUITE}");
  const suites = readdirSync(join(repoRoot, "tests/fixtures/recorded/github"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expectAllPass(suites.map((suite) => template.replaceAll("${SUITE}", suite)));
});

test("#227/AC4 the Ticket PR takes the title the Agent checked with the PR title gate", () => {
  const workflow = readRepoFile(".github/workflows/autopilot-ticket.yml");
  expect(stepScript(".github/workflows/autopilot-ticket.yml", "Open the PR")).toContain(
    '--title "$(head -n1 "$RUNNER_TEMP/patch/pr-title.txt")"',
  );
  expect(workflow).toMatch(/Write the PR title to \$\{\{ runner\.temp \}\}\/pr-title\.txt: one line, Conventional/);
  expect(workflow).toMatch(/checked with `pnpm check:pr-title "<title>"`/);
});

test("#227/AC5 the sync PR title that couldn't merge (#225) is rejected (sad path)", () => {
  const verdict = checkPrTitle("Sync main into milestone/M0-foundations");
  expect(verdict).toMatchObject({ status: 1, log: { level: "error", event: "pr_title.rejected", valid: false } });
  expect(verdict.log?.rules).toEqual(expect.arrayContaining(["type-empty", "subject-empty"]));
  expect(verdict.stderr).toContain("✖ PR title isn't a Conventional Commit");
});
