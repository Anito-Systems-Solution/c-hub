import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { pnpm, repoRoot } from "./repo-fixture.js";
import { checkMap, commit, component, editMap, editText, type Mismatch, mapRepo } from "./map-fixture.js";

// check:map's offline rules (#282): each test breaks one link between the map and the repo.

test("the real repo's own files pass offline", () => {
  const result = pnpm(repoRoot, ["check:map", "--offline"]);

  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toMatch(/^The map is in sync \(\d+ components\)\.$/m);
});

test.each<[string, (dir: string) => void, Mismatch[]]>([
  [
    "a map that breaks its schema",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "core").layer = "cloud";
      });
    },
    [{ rule: "schema", message: "components.3.layer: must be one of client, server, worker, web, store, external" }],
  ],
  [
    "a component id used twice",
    (dir) => {
      editMap(dir, (map) => {
        map.components.push({ ...component(map, "dogfood"), tickets: [], requirements: [] });
      });
    },
    [{ rule: "ids", message: 'component id "dogfood" is used twice' }],
  ],
  [
    "a dependency that is not a component",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "core").depends_on = ["kernel"];
      });
    },
    [{ rule: "depends-on", message: 'core depends on "kernel", which is not a component' }],
  ],
  [
    "a Ticket in two components",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "cli").tickets.push(15);
      });
    },
    [{ rule: "tickets", message: "Ticket #15 is in more than one component: core, cli" }],
  ],
  [
    "an ADR that does not exist",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "core").adrs.push("0099");
      });
    },
    [{ rule: "adrs", message: "core cites ADR 0099, which is not in docs/adr/" }],
  ],
  [
    "a superseded ADR still cited",
    (dir) => {
      editText(dir, "docs/adr/0006-postgres-everywhere.md", (text) => `${text}\nStatus: superseded by ADR 0031\n`);
    },
    [
      { rule: "adrs", message: "postgres cites ADR 0006, which is superseded" },
      { rule: "adrs", message: "code-analysis cites ADR 0006, which is superseded" },
    ],
  ],
  [
    "an ADR nothing cites",
    (dir) => {
      writeFileSync(join(dir, "docs/adr/0032-new-decision.md"), "# A new decision\n");
    },
    [{ rule: "adrs", message: "ADR 0032 is cited by no component and is not in cross_cutting_adrs" }],
  ],
  [
    "a requirement that does not exist",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "core").requirements.push(99);
      });
    },
    [{ rule: "requirements", message: "core delivers requirement 99, which is not in docs/requirements.md" }],
  ],
  [
    "a requirement no component delivers",
    (dir) => {
      editText(dir, "docs/requirements.md", (text) => `${text}| 26 | **Something new.** | #282 | |\n`);
    },
    [{ rule: "requirements", message: "requirement 26 is delivered by no component" }],
  ],
  [
    "the register's map column disagreeing with the map",
    (dir) => {
      editText(dir, "docs/requirements.md", (text) =>
        text.replace("M0-04 #14 | `repo-machinery` |", "M0-04 #14 | `repo-machinery`, `core` |"),
      );
    },
    [
      {
        rule: "requirements",
        message: "requirement 7: requirements.md lists [core, repo-machinery] but the map has [repo-machinery]",
      },
    ],
  ],
  [
    "architecture.md naming a component differently",
    (dir) => {
      editText(dir, "docs/agents/architecture.md", (text) =>
        text.replace("| `vault` | Vault |", "| `vault` | Secret store |"),
      );
    },
    [{ rule: "architecture", message: 'architecture.md names vault "Secret store", the map "Vault"' }],
  ],
  [
    "architecture.md missing a component",
    (dir) => {
      editText(dir, "docs/agents/architecture.md", (text) => text.replace(/^\| `dogfood` .*\n/m, ""));
    },
    [{ rule: "architecture", message: "architecture.md does not list component dogfood" }],
  ],
  [
    "a component named after a term that is not in the glossary",
    (dir) => {
      editMap(dir, (map) => {
        component(map, "sessions").name = "Sittings";
      });
      editText(dir, "docs/agents/architecture.md", (text) =>
        text.replace("| `sessions` | Sessions |", "| `sessions` | Sittings |"),
      );
    },
    [{ rule: "glossary", message: 'sessions is named after "Sittings", which is not a term in GLOSSARY.md' }],
  ],
  [
    "a lifted_from section that is not in lifting-map.md",
    (dir) => {
      editMap(dir, (map) => {
        const lift = component(map, "graph-extract").lifted_from[0];
        if (lift) lift.section = "B. Code graph";
      });
    },
    [
      {
        rule: "lifting",
        message: 'graph-extract lifts from "B. Code graph", which is not a heading in lifting-map.md',
      },
    ],
  ],
])("fails on %s", (_kind, breakIt, expected) => {
  const dir = mapRepo();
  breakIt(dir);

  const result = checkMap(dir, ["--offline"]);

  expect(result.status, result.output).toBe(1);
  expect(result.mismatches).toEqual(expected);
});

test("fails on a file added under apps/ that no component's paths cover, and passes on a covered one", () => {
  const dir = mapRepo();
  for (const path of ["apps/server/src/reports/report.ts", "packages/core/src/errors/new-error.ts"]) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "export {};\n");
  }
  commit(dir);

  const result = checkMap(dir, ["--offline", "--base", "HEAD~1"]);

  expect(result.status, result.output).toBe(1);
  expect(result.mismatches).toEqual([
    { rule: "paths", message: "apps/server/src/reports/report.ts is added but no component's paths cover it" },
  ]);
});

test("prints each mismatch as `rule: message` and exits 1 without --json", () => {
  const dir = mapRepo();
  editMap(dir, (map) => {
    component(map, "core").depends_on = ["kernel"];
  });

  const result = pnpm(dir, ["check:map", "--offline"]);

  expect(result.status).toBe(1);
  expect(result.stdout).toBe('depends-on: core depends on "kernel", which is not a component\n');
});
