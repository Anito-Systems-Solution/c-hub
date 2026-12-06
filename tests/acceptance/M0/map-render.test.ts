import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pnpm } from "./repo-fixture.js";
import {
  component,
  editMap,
  editRecording,
  issuesOf,
  mapRepo,
  readMap,
  RECORDING,
  TICKETS_PAGE_2,
} from "./map-fixture.js";

// `pnpm map:render <outDir>` (#282): the system map page the owner opens on GitHub Pages.

const TICKETS = "issues?labels=ticket&state=all&per_page=100";

function render(dir: string, from = RECORDING) {
  const result = pnpm(dir, ["map:render", "site", "--from", from]);
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(join(dir, "site/index.html"), "utf8");
}

const boxClass = (html: string, id: string) => new RegExp(`class="box ([^"]+)" id="box-${id}"`).exec(html)?.[1];

test("shows every component as a box coloured by its status, with counts, the commit and an in-sync banner", () => {
  const dir = mapRepo();
  const html = render(dir);
  const shown = JSON.parse(pnpm(dir, ["map", "--from", RECORDING, "--json"]).stdout) as {
    id: string;
    status: string;
  }[];

  expect(html).toContain('<section class="banner ok" role="status"><strong>In sync.</strong>');
  for (const view of shown) expect(boxClass(html, view.id)).toBe(`s-${view.status.replace(" ", "-")}`);
  expect(boxClass(html, "core")).toBe("s-built");
  expect(boxClass(html, "vault")).toBe("s-planned");
  expect(html).toMatch(/<strong>\d+<\/strong> Built/);
  expect(html).toContain(`${String(readMap(dir).components.length)} parts`);
  expect(html).toMatch(
    /Updated <time datetime="\d{4}-\d\d-\d\dT[^"]+">[^<]+ UTC<\/time> from commit <a href="https:\/\/github\.com\/[^"]+\/commit\/[0-9a-f]{40}">/,
  );
  expect(html).toContain('id="detail-core"');
  expect(html).toContain("/issues/15");
});

test("lists every mismatch in a red banner when the map is out of sync", () => {
  const dir = mapRepo();
  editMap(dir, (m) => {
    component(m, "core").depends_on.push("no-such-part");
  });
  const html = render(dir);

  expect(html).toContain('<section class="banner bad" role="alert"><strong>Out of sync: ');
  expect(html).toContain(
    "<li><code>depends-on</code> core depends on &quot;no-such-part&quot;, which is not a component</li>",
  );
});

test("escapes titles from GitHub, and loads nothing from the network", () => {
  const dir = mapRepo();
  editRecording(dir, (recording) => {
    const ticket = [TICKETS, TICKETS_PAGE_2]
      .flatMap((path) => issuesOf(recording, path))
      .find((issue) => issue.number === 15);
    if (ticket) ticket.title = `<img src=x onerror="alert(1)"> & 'more'`;
  });
  const html = render(dir);

  expect(html).not.toContain("<img src=x");
  expect(html).toContain("#15 &lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;more&#39;");
  expect(html).not.toMatch(/<(script|link|img|iframe)[^>]+(src|href)=/);
});

test("still renders from the repo, with status unknown, when GitHub can't be read", () => {
  const dir = mapRepo();
  const html = render(dir, "no-recording.json");

  expect(html).toContain('<section class="banner warn" role="status"><strong>Live status unavailable.</strong>');
  expect(boxClass(html, "core")).toBe("s-unknown");
  expect(html).toContain("Status unknown");
});

// "How the agents are doing" (#301): the weekly scorecard from report.mjs's metrics.json.
const METRICS = {
  week: "2026-W49",
  from: "2026-11-30T00:00:00.000Z",
  to: "2026-12-06T09:00:00.000Z",
  total: 25,
  buckets: { useful: 15, failed: 10, polling: 0, subagents: 0, overhead: 0, past120k: 0, unattributed: 0 },
  models: [{ model: "claude-opus-5-5", runs: 4, perRun: 6.25, failedShare: 0.25 }],
  nextToFix: [{ stage: "Recover", dollars: 10 }],
  stages: [
    {
      stage: "Recover",
      question: "How much goes on failed runs?",
      status: "red",
      dollars: 10,
      reasons: [{ reason: "missing <workflows> permission", dollars: 10 }],
      metrics: [
        {
          id: "failed-share",
          label: "Spend on failed runs",
          unit: "%",
          target: "< 10%",
          value: 0.4,
          n: 4,
          status: "red",
        },
      ],
    },
  ],
  history: [
    { week: "2026-W48", stages: { Recover: "amber" } },
    { week: "2026-W49", stages: { Recover: "red" } },
  ],
};

test("adds the agents' scorecard from --metrics, with n on every number, and publishes metrics.json beside it", () => {
  const dir = mapRepo();
  writeFileSync(join(dir, "metrics.json"), JSON.stringify(METRICS));
  const result = pnpm(dir, ["map:render", "site", "--from", RECORDING, "--metrics", "metrics.json"]);
  expect(result.status, result.stderr).toBe(0);
  const html = readFileSync(join(dir, "site/index.html"), "utf8");

  expect(html).toContain("<h2>How the agents are doing</h2>");
  expect(html).toContain("Spend on failed runs: <strong>40%</strong>");
  expect(html).toContain("target &lt; 10%, n=4");
  expect(html).toContain("missing &lt;workflows&gt; permission $10.00");
  expect(html).toMatch(/<h3>Next to fix<\/h3><ol><li><strong>Recover<\/strong>/);
  expect(html).toContain('class="seg b-failed" style="width:40.00%"');
  expect(html).toContain('title="2026-W48: Watch"');
  expect(JSON.parse(readFileSync(join(dir, "site/metrics.json"), "utf8"))).toEqual(METRICS);
});

test("without --metrics there is no scorecard; an unreadable one shows a short note", () => {
  const dir = mapRepo();
  expect(render(dir)).not.toContain("How the agents are doing");
  const result = pnpm(dir, ["map:render", "site", "--from", RECORDING, "--metrics", "missing.json"]);
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(join(dir, "site/index.html"), "utf8")).toContain("The scorecard couldn't be read this time.");
  expect(existsSync(join(dir, "site/metrics.json"))).toBe(false);
});
