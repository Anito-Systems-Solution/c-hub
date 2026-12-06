// "How the agents are doing" (#301, plan #297): the weekly scorecard drawn on the system map page, from the
// metrics.json that scripts/agent-metrics/report.mjs writes. The stage table (green, amber or red, every number with
// its sample size `n`), the "where the money goes" bar, the next-to-fix list, and the model panel. Trends show once
// two or more weeks exist. Every value goes through `escape`.
import { BUCKETS } from "./agent-metrics/scorecard.mjs";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);
const money = (n) => `$${Number(n).toFixed(2)}`;
const STATUS_LABEL = { green: "On target", amber: "Watch", red: "Off target", none: "No data yet" };

const FORMATS = {
  "%": (v) => `${Math.round(v * 100)}%`,
  $: money,
  tokens: (v) => `${Math.round(v / 1000)}k`,
  "×": (v) => `${v.toFixed(1)}×`,
  h: (v) => `${Math.round(v)}h`,
  min: (v) => `${Math.round(v)} min`,
};
const formatValue = (value, unit) =>
  value === null ? "–" : (FORMATS[unit] ?? ((v) => String(Math.round(v * 10) / 10)))(value);

const dot = (status, title) =>
  `<span class="dot st-${escape(status)}" title="${escape(title)}" aria-label="${escape(title)}"></span>`;

/** The stage's status over past weeks, oldest first; nothing until two weeks exist. */
function trend(stage, history) {
  if (history.length < 2) return "";
  const dots = history
    .slice(-6)
    .map((h) => dot(h.stages[stage] ?? "none", `${h.week}: ${STATUS_LABEL[h.stages[stage] ?? "none"]}`));
  return `<span class="trend">${dots.join("")}</span>`;
}

function metricRow(m) {
  return `<li class="st-${escape(m.status)}">${dot(m.status, STATUS_LABEL[m.status])} ${escape(m.label)}: <strong>${escape(formatValue(m.value, m.unit))}</strong> <span class="hint">target ${escape(m.target)}, n=${escape(m.n)}</span></li>`;
}

function stageRow(stage, history) {
  const reasons = (stage.reasons ?? []).length
    ? `<p class="hint">Failed-run spend by reason: ${stage.reasons.map((r) => `${escape(r.reason)} ${money(r.dollars)}`).join("; ")}</p>`
    : "";
  return `<tr class="st-${escape(stage.status)}"><th scope="row">${dot(stage.status, STATUS_LABEL[stage.status])} ${escape(stage.stage)}<br><span class="hint">${escape(stage.question)}</span>${trend(stage.stage, history)}</th>
<td><ul class="metrics">${stage.metrics.map(metricRow).join("")}</ul>${reasons}</td></tr>`;
}

function moneyBar(report) {
  const parts = BUCKETS.map((b) => ({ ...b, dollars: report.buckets[b.id] ?? 0 })).filter((b) => b.dollars > 0);
  const total = parts.reduce((sum, b) => sum + b.dollars, 0);
  if (total === 0) return `<p class="hint">No spend recorded this week yet.</p>`;
  const share = (b) => (b.dollars / total) * 100;
  const bar = parts
    .map(
      (b) =>
        `<span class="seg b-${escape(b.id)}" style="width:${share(b).toFixed(2)}%" title="${escape(b.label)} ${money(b.dollars)}"></span>`,
    )
    .join("");
  const key = parts
    .map(
      (b) =>
        `<li><span class="swatch b-${escape(b.id)}"></span>${escape(b.label)} <strong>${money(b.dollars)}</strong> <span class="hint">${Math.round(share(b))}%</span></li>`,
    )
    .join("");
  return `<div class="moneybar" role="img" aria-label="Where the money goes">${bar}</div><ul class="legend">${key}</ul>`;
}

function nextToFix(report) {
  if (report.nextToFix.length === 0) return `<p>Nothing is off target this week.</p>`;
  const items = report.nextToFix.map(
    (s) => `<li><strong>${escape(s.stage)}</strong> <span class="hint">${money(s.dollars)} this week</span></li>`,
  );
  return `<ol>${items.join("")}</ol>`;
}

function modelPanel(report) {
  const rows = (report.models ?? []).map(
    (m) =>
      `<tr><td><code>${escape(m.model)}</code></td><td>${escape(m.runs)}</td><td>${money(m.perRun)}</td><td>${formatValue(m.failedShare, "%")}</td><td>${escape(m.merged ?? 0)}</td><td>${m.perMerged == null ? "–" : money(m.perMerged)}</td><td>${formatValue(m.firstTry ?? null, "%")}</td><td>${escape(m.bugs ?? 0)}</td></tr>`,
  );
  if (rows.length === 0) return `<p class="hint">No autopilot builds this week.</p>`;
  return `<table class="models"><thead><tr><th>Model</th><th>Builds (n)</th><th>$ per build</th><th>Failed</th><th>Merged</th><th>$ per merged Ticket</th><th>First try</th><th>Bugs</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** The section, or a short note when there is no metrics.json (the report couldn't run). */
export function scorecardSection(report) {
  if (!report)
    return `<section id="agents" class="scorecard"><h2>How the agents are doing</h2><p class="hint">The scorecard couldn't be read this time.</p></section>`;
  const history = report.history ?? [];
  return `<section id="agents" class="scorecard">
<h2>How the agents are doing</h2>
<p class="meta">Week ${escape(report.week)} so far (${escape(String(report.from).slice(0, 10))} to ${escape(String(report.to).slice(0, 10))}): ${money(report.total)} spent. Green is on target, amber is close, red is off target; n is how many samples a number rests on.</p>
<div class="cards">
<div class="card"><h3>Next to fix</h3>${nextToFix(report)}</div>
<div class="card"><h3>Autopilot builds by model</h3>${modelPanel(report)}</div>
</div>
<h3>Where the money goes</h3>
${moneyBar(report)}
<table class="stages"><tbody>
${report.stages.map((stage) => stageRow(stage, history)).join("\n")}
</tbody></table>
</section>`;
}

export const SCORECARD_CSS = `
.scorecard { padding: 8px 16px 32px; border-top: 1px solid var(--line); }
.scorecard h2 { font-size: 1.25rem; margin: 16px 0 4px; }
.scorecard h3 { font-size: 1rem; margin: 16px 0 6px; }
.scorecard .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.scorecard .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 4px 14px 10px; }
.scorecard table { width: 100%; border-collapse: collapse; }
.scorecard .stages th, .scorecard .stages td { text-align: left; vertical-align: top; padding: 10px 8px; border-top: 1px solid var(--line); }
.scorecard .stages th { width: 32%; }
.scorecard .models th, .scorecard .models td { text-align: left; padding: 4px 6px; }
.scorecard .metrics { list-style: none; margin: 0; padding: 0; }
.scorecard .metrics li { margin: 2px 0; }
.scorecard .trend { display: block; margin-top: 4px; }
.dot { display: inline-block; width: 11px; height: 11px; border-radius: 50%; margin-right: 3px; vertical-align: middle; }
.st-green .dot, .dot.st-green { background: var(--built); }
.dot.st-amber { background: var(--progress); }
.dot.st-red { background: var(--bad); }
.dot.st-none { background: var(--line); }
.moneybar { display: flex; height: 18px; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); }
.moneybar .seg { display: block; height: 100%; }
.b-useful { background: var(--built); border-color: var(--built); }
.b-failed { background: var(--bad); border-color: var(--bad); }
.b-polling { background: var(--progress); border-color: var(--progress); }
.b-subagents { background: var(--link); border-color: var(--link); }
.b-overhead { background: var(--planned); border-color: var(--planned); }
.b-past120k { background: #8e44ad; border-color: #8e44ad; }
.b-unattributed { background: var(--unknown-bg); border-color: var(--unknown); }
@media (max-width: 640px) { .scorecard .stages th { width: auto; display: block; border-top: 1px solid var(--line); } .scorecard .stages td { display: block; border-top: 0; padding-top: 0; } }
`;
