import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pnpm, repoRoot } from "./repo-fixture.js";
import { component, editMap, mapRepo, readMap, RECORDING } from "./map-fixture.js";

// `pnpm map` (#282): the table and one component, for agents.

const map = (dir: string, args: string[]) => pnpm(dir, ["map", "--from", RECORDING, ...args]);

test("prints one row per component with its layer, status, milestones and whether its code exists", () => {
  const dir = mapRepo();
  const result = map(dir, []);
  const lines = result.stdout.trimEnd().split("\n");

  expect(result.status, result.stderr).toBe(0);
  expect(lines[0]).toMatch(/^ID +LAYER +STATUS +MILESTONE +CODE$/);
  expect(lines).toHaveLength(readMap(dir).components.length + 1);
  expect(lines).toContainEqual(expect.stringMatching(/^core +server +built +M0 Foundations +yes$/));
  expect(lines).toContainEqual(expect.stringMatching(/^vault +server +planned +M6 Vault +no$/));
  expect(lines).toContainEqual(expect.stringMatching(/^dogfood +external +planned +M11 Dogfood and v1 +(no|-)$/));
  const statusColumn = (lines[0] ?? "").indexOf("STATUS");
  expect(lines.every((line) => line.length < statusColumn || line[statusColumn - 1] === " ")).toBe(true);
});

test("prints one component in full, or as JSON", () => {
  const dir = mapRepo();
  editMap(dir, (m) => {
    Object.assign(component(m, "core"), {
      paths: ["packages/core/*", "packages/core/src/errors/**"],
      adrs: ["0011", "0012"],
      owns: "Shared types",
    });
  });
  const dependents = readMap(dir)
    .components.filter((c) => c.depends_on.includes("core"))
    .map((c) => c.id);

  expect(map(dir, ["core"]).stdout).toBe(
    [
      "core  Core types and foundation",
      "Layer: server   Status: built",
      "Owns: Shared types",
      "Milestones: M0 Foundations   Specs: #1",
      "Tickets:",
      "  #15  M0-12 Logging and error foundation  closed",
      "Depends on: -",
      `Dependents: ${dependents.join(", ")}`,
      "Paths (code exists: yes):",
      "  packages/core/*",
      "  packages/core/src/errors/**",
      "ADRs: 0011, 0012",
      "Requirements: 13",
      "Lifted from: -",
      "",
    ].join("\n"),
  );
  expect(JSON.parse(map(dir, ["vault", "--json"]).stdout)).toMatchObject({
    id: "vault",
    status: "planned",
    milestones: ["M6 Vault"],
    specs: [7],
    hasCode: false,
  });
});

test("an unknown component is an error, with exit 2 (sad path)", () => {
  const result = map(mapRepo(), ["kernel"]);

  expect(result.status).toBe(2);
  expect(result.stderr).toContain('map: no component "kernel"; `pnpm map` lists them');
});

test("--ticket prints the component that lists the Ticket, as `pnpm map <id>` does", () => {
  const dir = mapRepo();

  expect(map(dir, ["--ticket", "15"]).stdout).toBe(map(dir, ["core"]).stdout);
  expect(JSON.parse(map(dir, ["--ticket", "#15", "--json"]).stdout)).toMatchObject({ id: "core" });
});

test("--ticket on an issue no component lists is an error, with exit 2 (sad path)", () => {
  const result = map(mapRepo(), ["--ticket", "99999"]);

  expect(result.status).toBe(2);
  expect(result.stdout).not.toContain("Layer:");
  expect(result.stderr).toContain("map: issue #99999 is in no component; `pnpm map` lists them");
});

test("map.mjs runs from its own folder: the script exists where package.json points", () => {
  const result = spawnSync("node", [join(repoRoot, "scripts/map.mjs")], { encoding: "utf8" });

  expect(result.status).toBe(2);
  expect(result.stderr).toContain("usage: map.mjs show");
});
