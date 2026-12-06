import { readFileSync } from "node:fs";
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
