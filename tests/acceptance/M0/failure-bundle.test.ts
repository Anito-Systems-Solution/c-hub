import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { beforeAll, expect, inject, test } from "vitest";
import { inheritedRunVariable } from "../harness/global-setup.js";
import { TEST_SECRETS } from "../harness/index.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const fixtures = "tests/fixtures/gates/acceptance-failure";
const fixtureNames = ["teapot", "sandbox-kinds", "browser-text", "leak", "redaction"] as const;
type FixtureName = (typeof fixtureNames)[number];

interface ChildRun {
  status: number | null;
  output: string;
  bundles: string;
}

/** Runs one fixture file in a child Vitest process that reuses this run's image, network and Postgres. */
function runFixture(name: FixtureName): Promise<ChildRun> {
  const bundles = join(repoRoot, "test-results", "fixture-runs", randomUUID(), "failure-bundles");
  const env = {
    ...process.env,
    [inheritedRunVariable]: JSON.stringify(inject("chubRun")),
    CHUB_FAILURE_BUNDLES: bundles,
  };
  const args = ["exec", "vitest", "run", "--config", `${fixtures}/vitest.config.ts`, `${fixtures}/${name}.test.ts`];
  const child = spawn("pnpm", args, { cwd: repoRoot, env });
  let output = "";
  const append = (chunk: Buffer) => {
    output += chunk.toString();
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return new Promise((resolve) => {
    child.on("close", (status) => {
      resolve({ status, output, bundles });
    });
  });
}

const runs = new Map<FixtureName, Promise<ChildRun>>();
beforeAll(() => {
  for (const name of fixtureNames) runs.set(name, runFixture(name));
});

async function fixtureRun(name: FixtureName): Promise<ChildRun> {
  const run = await runs.get(name);
  if (run === undefined) throw new Error(`fixture ${name} was not started`);
  return run;
}

const secretValues = Object.values(TEST_SECRETS);
const tokenShape = /chub_cli_[A-Za-z0-9]{8,}/;

/** Every text a bundle holds: each file, and each entry of trace.zip unzipped. */
function bundleTexts(dir: string): { name: string; text: string }[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .flatMap((entry) => {
      const path = join(entry.parentPath, entry.name);
      if (entry.name.endsWith(".png")) return [];
      if (!entry.name.endsWith(".zip")) return [{ name: path, text: readFileSync(path, "utf8") }];
      return Object.entries(unzipSync(readFileSync(path))).map(([inner, bytes]) => ({
        name: `${path}!${inner}`,
        text: Buffer.from(bytes).toString("utf8"),
      }));
    });
}

const leaksIn = (texts: { name: string; text: string }[]) =>
  texts
    .filter(({ text }) => tokenShape.test(text) || secretValues.some((value) => text.includes(value)))
    .map(({ name }) => name);

function scanBundle(dir: string): { status: number | null; lines: Record<string, unknown>[]; stdout: string } {
  const result = spawnSync("node", ["scripts/scan-bundle.mjs", dir], { cwd: repoRoot, encoding: "utf8" });
  return { status: result.status, lines: jsonLines(result.stdout), stdout: result.stdout + result.stderr };
}

test("M0-13/AC2 A failing scenario leaves a failure bundle", async () => {
  const { status, output, bundles } = await fixtureRun("teapot");
  expect(status).toBe(1);
  const dir = join(bundles, "FX-13__AC2");
  const summary = readFileSync(join(dir, "summary.md"), "utf8");
  expect(summary).toContain("Scenario: FX-13/AC2");
  expect(summary).toContain("Failing step: expect teapot");
  expect(output).toContain("# Failure bundle: FX-13/AC2");
  expect(output).toContain("Failing step: expect teapot");

  const ids = /Correlation ids: (.+)/.exec(summary)?.[1]?.split(", ") ?? [];
  const serverLines = jsonLines(readFileSync(join(dir, "server.log.jsonl"), "utf8"));
  expect(ids).toHaveLength(1);
  expect(serverLines).toEqual([expect.objectContaining({ event: "http.request.completed", correlation_id: ids[0] })]);

  const tables = readdirSync(join(dir, "db"));
  expect(tables).toContain("kysely_migration.json");
  for (const table of tables) {
    expect(JSON.parse(readFileSync(join(dir, "db", table), "utf8"))).not.toEqual([]);
  }

  // A scenario run on each sandbox kind (`describeEachSandbox`) leaves one bundle per kind (#213).
  const kinds = await fixtureRun("sandbox-kinds");
  expect(kinds.status).toBe(1);
  const kindDirs = { org: "FX-13__AC2__org", personal: "FX-13__AC2__personal" };
  expect(readdirSync(kinds.bundles).sort()).toEqual(Object.values(kindDirs));
  for (const [kind, kindDir] of Object.entries(kindDirs)) {
    const kindSummary = readFileSync(join(kinds.bundles, kindDir, "summary.md"), "utf8");
    expect(kindSummary).toContain(`Failing step: fail on ${kind}`);
  }
});

test("M0-13/AC3 A browser failure includes trace and screenshot", async () => {
  const { status, output, bundles } = await fixtureRun("browser-text");
  expect(status).toBe(1);
  const dir = join(bundles, "FX-13__AC3");
  expect(existsSync(join(dir, "trace.zip"))).toBe(true);
  expect(existsSync(join(dir, "screenshot.png"))).toBe(true);
  expect(output).toContain('waited 2000ms for: text "nope"');
  expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain('waited 2000ms for: text "nope"');
});

test("M0-13/AC4 A leaked test Secret fails the run", async () => {
  const { status, output } = await fixtureRun("leak");
  expect(status).toBe(1);
  expect(output).toMatch(
    /secret\.leaked: TEST_SECRETS\.webhookSecret in cli log \S+\/\.chub\/logs\/2026-12-05\.jsonl line 2/,
  );
  expect(output).not.toContain(TEST_SECRETS.webhookSecret);
});

test("M0-13/AC9 A failure bundle is scanned and redacted before upload", async () => {
  const { status, bundles } = await fixtureRun("redaction");
  expect(status).toBe(1);
  const dir = join(bundles, "FX-13__AC9");
  const before = bundleTexts(dir);
  expect(before.some(({ name, text }) => name.includes("trace.zip!") && text.includes(TEST_SECRETS.clientSecret))).toBe(
    true,
  );
  expect(readFileSync(join(dir, "cli.log.jsonl"), "utf8")).toMatch(tokenShape);

  const first = scanBundle(bundles);
  expect(first.status).toBe(0);
  expect(first.lines).toContainEqual(expect.objectContaining({ event: "bundle.redacted" }));
  expect(leaksIn([{ name: "scan output", text: first.stdout }])).toEqual([]);
  expect(leaksIn(bundleTexts(dir))).toEqual([]);

  const second = scanBundle(bundles);
  expect(second.status).toBe(0);
  expect(second.lines).toContainEqual(expect.objectContaining({ event: "bundle.redacted", total: 0 }));
});
