import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { jsonLines, pnpm, repoRoot } from "./repo-fixture.js";

const FLOORPLAN = "https://github.com/haydenschmitty/floorplan";
const FLOORPLAN_COMMIT = "94f81b463b7617e06d873ac71323ce71644c8399";
const GRAPHIFY = "https://github.com/Graphify-Labs/graphify";
const GRAPHIFY_COMMIT = "32836e2b92d7e5e65f709f6d920e4c13af5e59f6";
const ROUTES = "packages/analysis/src/lifted/floorplan/lib/routes.mjs";

interface Lifted {
  upstream: string;
  path: string;
  commit: string;
  licence: string;
}

const floorplanRoutes: Lifted = {
  upstream: FLOORPLAN,
  path: "lib/routes.mjs",
  commit: FLOORPLAN_COMMIT,
  licence: "MIT",
};

function header(values: Lifted, marker = "//"): string {
  return [
    `${marker} lifted-from: ${values.upstream}`,
    `${marker} lifted-path: ${values.path}`,
    `${marker} lifted-commit: ${values.commit}`,
    `${marker} lifted-licence: ${values.licence}`,
    `${marker} lifted-mode: copy`,
    "",
    "export {};",
    "",
  ].join("\n");
}

function row(chubPath: string, values: Lifted): string {
  return `| \`${chubPath}\` | ${values.upstream} | \`${values.path}\` | \`${values.commit}\` | ${values.licence} | copy | none |`;
}

function ledger(fileRows: string[], packRows: string[] = []): string {
  return [
    "# Lifted code",
    "",
    "## Lifted files",
    "",
    "| chub path | lifted-from | lifted-path | lifted-commit | lifted-licence | lifted-mode | chub edits |",
    "|---|---|---|---|---|---|---|",
    ...fileRows,
    "",
    "## Vendored packs",
    "",
    "| Folder | Upstream | Upstream folders | Commit | Licence | Licence file | chub edits |",
    "|---|---|---|---|---|---|---|",
    ...packRows,
    "",
  ].join("\n");
}

function notice(upstreams: string[]): string {
  const rule = "=".repeat(80);
  return [
    "chub",
    "",
    ...upstreams.flatMap((url) => [rule, "Upstream (MIT License)", url, rule, "", "notice text", ""]),
  ].join("\n");
}

/** A temporary git repo with the gate, the real README (its planned upstreams), and the given files. */
function liftedRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-lifted-"));
  for (const path of ["package.json", "README.md", "scripts/check-lifted.mjs", "scripts/log.mjs"]) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(dir, path));
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}

function floorplanRepo(rowValues: Lifted = floorplanRoutes, noticeUpstreams = [FLOORPLAN]): string {
  return liftedRepo({
    [ROUTES]: header(floorplanRoutes),
    "packages/analysis/src/lifted/floorplan/index.ts": "export {};\n",
    "LIFTED.md": ledger([row(ROUTES, rowValues)]),
    NOTICE: notice(noticeUpstreams),
  });
}

function checkLifted(cwd: string) {
  const result = pnpm(cwd, ["check:lifted", "--format=json"]);
  const lines = jsonLines(result.stdout);
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    lines,
    violations: lines.filter((line) => line.event === "lifted.violation"),
  };
}

test("M0-04/AC1 the real repo passes", () => {
  const result = checkLifted(repoRoot);

  expect(result.status, result.output).toBe(0);
  expect(result.lines).toEqual([
    expect.objectContaining({ event: "lifted.checked", files: 0, packs: 1, violations: 0 }),
  ]);
  expect(result.lines.some((line) => line.level === "error")).toBe(false);
});

test("M0-04/AC2 a matching header and row pass", () => {
  const result = checkLifted(floorplanRepo());

  expect(result.status, result.output).toBe(0);
  expect(result.lines).toContainEqual(expect.objectContaining({ event: "lifted.checked", files: 1, violations: 0 }));
});

test("M0-04/AC3 a header and row that disagree fail", () => {
  const result = checkLifted(floorplanRepo({ ...floorplanRoutes, commit: GRAPHIFY_COMMIT }));

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([
    expect.objectContaining({ level: "error", reason: "field-mismatch", field: "commit", path: ROUTES }),
  ]);
});

test("M0-04/AC4 missing header, orphan row and missing file fail", () => {
  const orphan = "packages/analysis/src/blueprint/infra/routes-port.ts";
  const gone = "packages/analysis/src/lifted/floorplan/lib/gone.mjs";
  const repo = liftedRepo({
    "packages/analysis/src/lifted/floorplan/lib/bare.mjs": "export {};\n",
    [orphan]: header(floorplanRoutes),
    "LIFTED.md": ledger([row(gone, floorplanRoutes)]),
    NOTICE: notice([FLOORPLAN]),
  });

  const result = checkLifted(repo);

  expect(result.status).toBe(1);
  expect(result.violations.map(({ reason, path }) => ({ reason, path }))).toEqual([
    { reason: "missing-header", path: "packages/analysis/src/lifted/floorplan/lib/bare.mjs" },
    { reason: "missing-row", path: orphan },
    { reason: "missing-file", path: gone },
  ]);
});

test("M0-04/AC5 Apache-2.0 code without NOTICE fails", () => {
  const ids = "workers/graph/src/chub_graph/lifted/graphify/ids.py";
  const graphifyIds: Lifted = {
    upstream: GRAPHIFY,
    path: "graphify/ids.py",
    commit: GRAPHIFY_COMMIT,
    licence: "Apache-2.0",
  };
  const repo = liftedRepo({
    [ids]: header(graphifyIds, "#").replace("export {};", "ID = 1"),
    "LIFTED.md": ledger([row(ids, graphifyIds)]),
    NOTICE: notice([GRAPHIFY]),
  });

  const result = checkLifted(repo);

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([
    expect.objectContaining({ reason: "missing-notice", path: "workers/graph/src/chub_graph/lifted/graphify/" }),
  ]);
});

test("M0-04/AC6 a broken pack row fails", () => {
  const skills = "https://github.com/mattpocock/skills";
  const commit = "5da0a4333732cf4228a9a8cdb3559d0032ae96ef";
  const repo = liftedRepo({
    ".agents/skills/tdd/SKILL.md": "# tdd\n",
    "LIFTED.md": ledger(
      [],
      [`| \`.agents/skills/\` | ${skills} | \`skills/*\` | \`${commit}\` | MIT | \`.agents/skills/LICENSE\` | none |`],
    ),
    NOTICE: notice([skills]),
  });

  const result = checkLifted(repo);

  expect(result.status).toBe(1);
  expect(result.violations).toEqual([
    expect.objectContaining({ reason: "missing-pack-licence", path: ".agents/skills/LICENSE" }),
  ]);
});

test("M0-04/AC7 NOTICE follows LIFTED.md", () => {
  const unknown = "https://github.com/example/unknown";

  const missing = checkLifted(floorplanRepo(floorplanRoutes, []));
  expect(missing.status).toBe(1);
  expect(missing.violations).toEqual([
    expect.objectContaining({ reason: "missing-notice-section", upstream: FLOORPLAN }),
  ]);

  const stale = checkLifted(floorplanRepo(floorplanRoutes, [FLOORPLAN, unknown]));
  expect(stale.status).toBe(1);
  expect(stale.violations).toEqual([expect.objectContaining({ reason: "stale-notice-section", upstream: unknown })]);
});
