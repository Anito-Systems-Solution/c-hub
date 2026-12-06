// The system map page (#282): facts in, one self-contained HTML string out. No network requests: the CSS, the
// script and the arrows (an SVG the script draws between the boxes) are all inline. Every value from the map or
// from GitHub goes through `escapeHtml`, and each component's side panel is rendered here, so the script only
// shows and hides what's already escaped. Written for the owner: plain labels, light and dark, usable on a phone.
import { PAGE_CSS, PAGE_SCRIPT } from "./map-render-assets.mjs";
import { SCORECARD_CSS, scorecardSection } from "./map-render-scorecard.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);

const LAYERS = [
  { id: "client", label: "On each person's computer", hint: "the chub command line and Agent hooks" },
  { id: "web", label: "Web app", hint: "what people open in a browser" },
  { id: "server", label: "Team server", hint: "the shared service the team runs" },
  { id: "worker", label: "Background workers", hint: "jobs the server hands off" },
  { id: "store", label: "Stored data", hint: "where everything is kept" },
  { id: "external", label: "Outside chub", hint: "GitHub, upstream projects and the repo's own tooling" },
];

const STATUSES = [
  { id: "built", label: "Built", hint: "every Ticket is done" },
  { id: "in progress", label: "In progress", hint: "some Tickets are done or being worked on" },
  { id: "planned", label: "Planned", hint: "not started yet" },
  { id: "unknown", label: "Status unknown", hint: "GitHub could not be read" },
];

const statusOf = (id) => STATUSES.find((s) => s.id === id) ?? STATUSES[3];
const statusClass = (id) => `s-${id.replace(/\s+/g, "-")}`;
const pill = (id) => `<span class="pill ${statusClass(id)}">${escapeHtml(statusOf(id).label)}</span>`;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function ticketState(ticket) {
  if (ticket.state === null) return "not found on GitHub";
  if (ticket.state === "closed") return "done";
  return ticket.isClaimed ? "being built" : "to do";
}

/** The sync banner: in sync, the mismatches, or live status unavailable (with any mismatches the repo shows). */
function banner({ mismatches, githubError }) {
  const list =
    mismatches.length === 0
      ? ""
      : `<ul class="mismatches">${mismatches
          .map((m) => `<li><code>${escapeHtml(m.rule)}</code> ${escapeHtml(m.message)}</li>`)
          .join("")}</ul>`;
  if (githubError !== null) {
    const found = mismatches.length === 0 ? "" : ` The repo alone shows ${plural(mismatches.length, "mismatch")}.`;
    return `<section class="banner warn" role="status"><strong>Live status unavailable.</strong> GitHub could not be read, so this map shows the plan without what's built.${found} <span class="reason">(${escapeHtml(githubError)})</span>${list}</section>`;
  }
  if (mismatches.length === 0)
    return `<section class="banner ok" role="status"><strong>In sync.</strong> The map agrees with the code, the docs and GitHub.</section>`;
  return `<section class="banner bad" role="alert"><strong>Out of sync: ${plural(mismatches.length, "mismatch")}.</strong> The map and the repo or GitHub disagree. Each line below needs fixing:${list}</section>`;
}

function header({ views, repo, sha, generatedAt }) {
  const counts = STATUSES.map((s) => ({ ...s, count: views.filter((v) => v.status === s.id).length }))
    .filter((s) => s.id !== "unknown" || s.count > 0)
    .map(
      (s) =>
        `<li><span class="swatch ${statusClass(s.id)}"></span><strong>${s.count}</strong> ${escapeHtml(s.label)} <span class="hint">(${escapeHtml(s.hint)})</span></li>`,
    )
    .join("");
  const when = `${generatedAt.slice(0, 10)} ${generatedAt.slice(11, 16)} UTC`;
  const commit = `https://github.com/${repo}/commit/${sha}`;
  return `<header>
<h1>What chub is made of, and what's built</h1>
<p class="meta">Updated <time datetime="${escapeHtml(generatedAt)}">${escapeHtml(when)}</time> from commit <a href="${escapeHtml(commit)}"><code>${escapeHtml(sha.slice(0, 7))}</code></a>. ${plural(views.length, "part")}. Tap a box for its details.</p>
<ul class="legend" aria-label="Legend">${counts}<li class="arrow-key"><svg width="34" height="10" aria-hidden="true"><line x1="2" y1="5" x2="26" y2="5"/><path d="M26 1 L33 5 L26 9 Z"/></svg> A → B: A needs B</li></ul>
</header>`;
}

function box(view) {
  return `<button type="button" class="box ${statusClass(view.status)}" id="box-${escapeHtml(view.id)}" data-id="${escapeHtml(view.id)}" data-deps="${escapeHtml(view.depends_on.join(" "))}" aria-controls="panel"><span class="box-name">${escapeHtml(view.name)}</span><span class="box-status">${escapeHtml(statusOf(view.status).label)}</span></button>`;
}

function bands(views) {
  return LAYERS.map((layer) => {
    const members = views.filter((v) => v.layer === layer.id);
    if (members.length === 0) return "";
    return `<section class="band" aria-label="${escapeHtml(layer.label)}"><h2>${escapeHtml(layer.label)} <span class="hint">${escapeHtml(layer.hint)}</span></h2><div class="boxes">${members.map(box).join("")}</div></section>`;
  }).join("");
}

const list = (items, render, empty) =>
  items.length === 0
    ? `<p class="none">${empty}</p>`
    : `<ul>${items.map((item) => `<li>${render(item)}</li>`).join("")}</ul>`;
const link = (href, text) => `<a href="${escapeHtml(href)}">${text}</a>`;
const jump = (views) => (id) => {
  const name = views.find((v) => v.id === id)?.name ?? id;
  return `<button type="button" class="go" data-go="${escapeHtml(id)}">${escapeHtml(name)}</button>`;
};
const field = (title, body) => `<h3>${title}</h3>${body}`;

function codeLine(view) {
  if (view.paths.length === 0) return "No code folders: this part lives outside apps/, packages/ and workers/.";
  return view.hasCode ? "Code exists in these folders:" : "No code yet. It will go in:";
}

/** One component's side panel: everything `pnpm map <id>` prints, linked. */
function detail(view, { views, repo, adrFiles }) {
  const github = `https://github.com/${repo}`;
  const issue = (n, text) => link(`${github}/issues/${n}`, text);
  const adr = (id) =>
    link(`${github}/blob/main/docs/adr/${adrFiles[id] ?? ""}`, `ADR ${escapeHtml(id)}`) +
    (adrFiles[id] ? ` <span class="hint">${escapeHtml(adrFiles[id].slice(5, -3).replace(/-/g, " "))}</span>` : "");
  const ticket = (t) =>
    `${issue(t.number, `#${t.number} ${escapeHtml(t.title ?? "")}`)} <span class="state">${escapeHtml(ticketState(t))}</span>`;
  const lift = (l) => `${escapeHtml(l.upstream)} <span class="hint">(${escapeHtml(l.section)})</span>`;
  return `<section class="detail" id="detail-${escapeHtml(view.id)}" data-id="${escapeHtml(view.id)}" hidden>
<h2 tabindex="-1">${escapeHtml(view.name)}</h2>
<p>${pill(view.status)} <span class="hint">${escapeHtml(LAYERS.find((l) => l.id === view.layer)?.label ?? view.layer)} · id <code>${escapeHtml(view.id)}</code></span></p>
${field("What it owns", `<p>${escapeHtml(view.owns)}</p>`)}
${field("Milestone", list(view.milestones, escapeHtml, "No milestone yet."))}
${field(
  "Spec",
  list(view.specs, (n) => issue(n, `Spec #${n}`), "No Spec yet."),
)}
${field("Tickets", list(view.tickets, ticket, "No Tickets yet."))}
${field("Code", `<p>${codeLine(view)}</p>${view.paths.length === 0 ? "" : list(view.paths, (p) => `<code>${escapeHtml(p)}</code>`, "")}`)}
${field("Lifted from", list(view.lifted_from, lift, "Written for chub, not lifted."))}
${field("Decisions (ADRs)", list(view.adrs, adr, "None."))}
${field(
  "Requirements",
  list(view.requirements, (n) => link(`${github}/blob/main/docs/requirements.md`, `Requirement ${n}`), "None."),
)}
${field("Needs", list(view.depends_on, jump(views), "Nothing else in chub."))}
${field("Used by", list(view.dependents, jump(views), "Nothing else in chub."))}
</section>`;
}

/**
 * The whole page. `views` from componentViews, `mismatches` from mapMismatches, `githubError` the reason GitHub
 * couldn't be read (or null), `repo` as owner/name, `adrFiles` ADR id to file name.
 */
export function renderMapPage(page) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>chub system map</title>
<style>${PAGE_CSS}${SCORECARD_CSS}</style>
</head>
<body>
${banner(page)}
${header(page)}
<main id="map">
<svg id="arrows" aria-hidden="true"><defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z"/></marker></defs></svg>
${bands(page.views)}
</main>
<aside id="panel" hidden aria-label="Details"><button type="button" class="close" aria-label="Close details">×</button>
${page.views.map((view) => detail(view, page)).join("\n")}
</aside>
${"scorecard" in page ? scorecardSection(page.scorecard) : ""}
<script>${PAGE_SCRIPT}</script>
</body>
</html>
`;
}
