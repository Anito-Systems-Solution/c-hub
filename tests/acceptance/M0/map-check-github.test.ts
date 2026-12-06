import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot } from "./repo-fixture.js";
import {
  checkMap,
  component,
  editMap,
  editRecording,
  issuesOf,
  type Mismatch,
  mapRepo,
  online,
  type Recording,
  TICKETS_PAGE_2,
} from "./map-fixture.js";

// check:map's GitHub rules (#282), on the recorded milestones, Specs and Tickets, each edited to break one link.

test("the real map passes against the recorded GitHub data", () => {
  const result = online(mapRepo());

  expect(result.status, result.output).toBe(0);
  expect(result.mismatches).toEqual([]);
});

test.each<[string, (recording: Recording) => void, Mismatch[]]>([
  [
    "a milestone with no Spec",
    (recording) => {
      recording["milestones?state=all&per_page=100"]?.body.push({ title: "M12 Extra" });
    },
    [{ rule: "milestones", message: 'milestone "M12 Extra" needs exactly one spec issue, found none' }],
  ],
  [
    "a milestone with two Specs",
    (recording) => {
      const specs = issuesOf(recording, "issues?labels=spec&state=all&per_page=100");
      const m0 = specs.find((spec) => spec.number === 1);
      if (m0) specs.push({ ...m0, number: 999 });
      recording["issues/999/sub_issues?per_page=100"] = { status: 200, body: [] };
    },
    [{ rule: "milestones", message: 'milestone "M0 Foundations" needs exactly one spec issue, found #1, #999' }],
  ],
  [
    "a Ticket moved to another milestone without moving its Spec parent",
    (recording) => {
      const ticket = issuesOf(recording, TICKETS_PAGE_2).find((issue) => issue.number === 15);
      if (ticket) ticket.milestone = { title: "M1 Activity record" };
    },
    [
      {
        rule: "specs",
        message: 'Ticket #15 is in "M1 Activity record", whose Spec is #2, but its parent is #1',
      },
    ],
  ],
  [
    "a Ticket with no milestone",
    (recording) => {
      const ticket = issuesOf(recording, TICKETS_PAGE_2).find((issue) => issue.number === 15);
      if (ticket) ticket.milestone = null;
    },
    [{ rule: "specs", message: "Ticket #15 has no milestone" }],
  ],
  [
    "a Ticket in no component",
    (recording) => {
      const tickets = issuesOf(recording, TICKETS_PAGE_2);
      const model = tickets.find((issue) => issue.number === 15);
      if (model) tickets.push({ ...model, number: 300 });
      recording["issues/1/sub_issues?per_page=100"]?.body.push({ number: 300 });
    },
    [{ rule: "tickets", message: "Ticket #300 is in no component" }],
  ],
])("fails on %s (GitHub)", (_kind, breakIt, expected) => {
  const dir = mapRepo();
  editRecording(dir, breakIt);

  const result = online(dir);

  expect(result.status, result.output).toBe(1);
  expect(result.mismatches).toEqual(expected);
});

test("fails on a map Ticket that is not a ticket issue, and --offline skips that GitHub rule", () => {
  const dir = mapRepo();
  editMap(dir, (map) => {
    component(map, "dogfood").tickets.push(282);
  });

  expect(online(dir).mismatches).toEqual([
    { rule: "tickets", message: "dogfood lists #282, which is not a ticket issue" },
  ]);
  expect(checkMap(dir, ["--offline"]).mismatches).toEqual([]);
});

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, { steps: { run?: string; env?: Record<string, string> }[] }>;
}
const workflow = (name: string) => parse(readFileSync(join(repoRoot, ".github/workflows", name), "utf8")) as Workflow;

test("CI runs check:map on every PR against its base, and hourly and on issue changes on main", () => {
  const prStep = workflow("quality.yml").jobs.map?.steps.find((step) => step.run?.includes("pnpm check:map"));
  const drift = workflow("map.yml");
  const runs = drift.jobs.check?.steps.map((step) => step.run ?? "").join("\n") ?? "";

  expect(prStep?.run).toBe('pnpm check:map --base "$BASE"');
  expect(prStep?.env?.GH_TOKEN).toBe("${{ github.token }}");
  expect(Object.keys(drift.on).sort()).toEqual(["issues", "milestone", "schedule", "workflow_dispatch"]);
  expect(runs).toContain("node scripts/map.mjs check");
  expect(runs).toContain("--label bug --label ready-for-agent");
  expect(runs).toContain('echo "## Where the code goes"');
  expect(runs).toContain('echo "\\`docs/agents/\\`"');
  expect(runs).toContain('gh issue close "$open"');
});
