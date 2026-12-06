// The system map page's inline CSS and script (#282), kept apart from map-render-html.mjs so the markup reads on
// its own. The script draws the depends_on arrows between the boxes as SVG, and opens a box's side panel on click.

export const PAGE_CSS = `
:root {
  --bg: #f7f7f5; --card: #ffffff; --text: #1d1d1f; --muted: #5f6368; --line: #d6d6d2; --link: #0b57d0;
  --built: #1e7f45; --built-bg: #e3f4e9; --progress: #a15c00; --progress-bg: #fff1d6;
  --planned: #4a5568; --planned-bg: #eceef1; --unknown: #6b6b6b; --unknown-bg: #f0f0f0;
  --ok-bg: #e3f4e9; --ok: #135c31; --bad-bg: #fde7e7; --bad: #9b1c1c; --warn-bg: #fff1d6; --warn: #7a4600;
  --arrow: rgba(80, 80, 90, 0.28); --arrow-on: #0b57d0;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #141416; --card: #1f1f23; --text: #ececee; --muted: #a0a0a8; --line: #3a3a40; --link: #8ab4f8;
    --built: #6fd394; --built-bg: #173323; --progress: #f2b45a; --progress-bg: #3a2a10;
    --planned: #b4bccb; --planned-bg: #2a2d33; --unknown: #a0a0a0; --unknown-bg: #2a2a2a;
    --ok-bg: #173323; --ok: #9be3b5; --bad-bg: #3d1717; --bad: #ffb4b4; --warn-bg: #3a2a10; --warn: #ffd18a;
    --arrow: rgba(200, 200, 210, 0.22); --arrow-on: #8ab4f8;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
a { color: var(--link); }
code { font: 0.9em ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
.hint, .meta { color: var(--muted); font-weight: normal; }
.banner { padding: 12px 16px; border-bottom: 1px solid var(--line); }
.banner.ok { background: var(--ok-bg); color: var(--ok); }
.banner.bad { background: var(--bad-bg); color: var(--bad); }
.banner.warn { background: var(--warn-bg); color: var(--warn); }
.banner .reason { opacity: 0.8; overflow-wrap: anywhere; }
.mismatches { margin: 8px 0 0; padding-left: 20px; }
header { padding: 16px; }
h1 { font-size: 1.4rem; margin: 0 0 4px; }
.legend { list-style: none; display: flex; flex-wrap: wrap; gap: 8px 20px; padding: 0; margin: 12px 0 0; }
.legend li { display: flex; align-items: center; gap: 6px; }
.swatch { width: 14px; height: 14px; border-radius: 4px; border: 2px solid; display: inline-block; }
.arrow-key svg line { stroke: var(--muted); stroke-width: 2; }
.arrow-key svg path { fill: var(--muted); }
#map { position: relative; padding: 0 16px 32px; }
#arrows { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
#arrows path.edge { fill: none; stroke: var(--arrow); stroke-width: 1.5; }
#arrows marker path { fill: var(--arrow-on); }
#arrows path.edge.on { stroke: var(--arrow-on); stroke-width: 2.5; }
.band { position: relative; margin: 0 0 28px; }
.band h2 { font-size: 1rem; margin: 0 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }
.boxes { display: flex; flex-wrap: wrap; gap: 12px; }
.box { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  width: 190px; min-height: 64px; padding: 8px 10px; border-radius: 10px; border: 2px solid; background: var(--card);
  color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.box:hover, .box:focus-visible { outline: 3px solid var(--arrow-on); outline-offset: 1px; }
.box.selected { outline: 3px solid var(--arrow-on); }
.box-name { font-weight: 600; line-height: 1.25; }
.box-status { font-size: 0.8rem; font-weight: 600; }
.s-built { border-color: var(--built); background-color: var(--built-bg); }
.s-built .box-status, .pill.s-built { color: var(--built); }
.s-in-progress { border-color: var(--progress); background-color: var(--progress-bg); }
.s-in-progress .box-status, .pill.s-in-progress { color: var(--progress); }
.s-planned { border-color: var(--planned); background-color: var(--planned-bg); border-style: dashed; }
.s-planned .box-status, .pill.s-planned { color: var(--planned); }
.s-unknown { border-color: var(--unknown); background-color: var(--unknown-bg); border-style: dotted; }
.s-unknown .box-status, .pill.s-unknown { color: var(--unknown); }
.pill { display: inline-block; padding: 1px 10px; border-radius: 999px; border: 1px solid; font-weight: 600; font-size: 0.85rem; }
#panel { position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 100%); overflow-y: auto; z-index: 10;
  background: var(--card); border-left: 1px solid var(--line); padding: 16px 20px 40px; box-shadow: -6px 0 24px rgba(0,0,0,.15); }
#panel h2 { margin: 0 32px 6px 0; font-size: 1.25rem; }
#panel h3 { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 18px 0 4px; }
#panel ul { margin: 0; padding-left: 18px; }
#panel p { margin: 0 0 4px; }
#panel .none { color: var(--muted); }
#panel .state { color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
.close { position: absolute; top: 10px; right: 12px; font-size: 1.6rem; line-height: 1; background: none; border: 0; color: var(--text); cursor: pointer; }
.go { background: none; border: 0; padding: 0; color: var(--link); text-decoration: underline; font: inherit; cursor: pointer; text-align: left; }
@media (max-width: 640px) {
  .box { width: calc(50% - 6px); }
  #arrows path.edge:not(.on) { display: none; }
  #panel { top: auto; height: 75vh; width: 100%; border-left: 0; border-top: 1px solid var(--line); border-radius: 14px 14px 0 0; }
}
`;

export const PAGE_SCRIPT = `
(() => {
  const svg = document.getElementById("arrows");
  const map = document.getElementById("map");
  const panel = document.getElementById("panel");
  const NS = "http://www.w3.org/2000/svg";
  let selected = null;

  // An arrow from a box to each box it depends on, edge to edge, as a gentle curve.
  function draw() {
    svg.querySelectorAll("path.edge").forEach((p) => p.remove());
    const origin = map.getBoundingClientRect();
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height }; };
    document.querySelectorAll(".box").forEach((from) => {
      for (const dep of from.dataset.deps.split(" ").filter(Boolean)) {
        const to = document.getElementById("box-" + dep);
        if (!to) continue;
        const a = rect(from), b = rect(to);
        const down = b.y > a.y + a.h / 2, up = b.y + b.h / 2 < a.y;
        const x1 = a.x + a.w / 2, y1 = down ? a.y + a.h : up ? a.y : a.y + a.h / 2;
        const x2 = b.x + b.w / 2, y2 = down ? b.y : up ? b.y + b.h : b.y + b.h / 2;
        const bend = Math.max(30, Math.abs(y2 - y1) / 2) * (up ? -1 : 1);
        const path = document.createElementNS(NS, "path");
        path.setAttribute("class", "edge");
        path.setAttribute("d", "M" + x1 + " " + y1 + " C" + x1 + " " + (y1 + bend) + " " + x2 + " " + (y2 - bend) + " " + x2 + " " + y2);
        path.dataset.from = from.dataset.id;
        path.dataset.to = dep;
        svg.appendChild(path);
      }
    });
    highlight();
  }

  function highlight() {
    svg.querySelectorAll("path.edge").forEach((p) => {
      const on = selected !== null && (p.dataset.from === selected || p.dataset.to === selected);
      p.classList.toggle("on", on);
      if (on) p.setAttribute("marker-end", "url(#head)"); else p.removeAttribute("marker-end");
    });
  }

  function open(id) {
    const detail = document.getElementById("detail-" + id);
    if (!detail) return;
    selected = id;
    panel.querySelectorAll(".detail").forEach((d) => { d.hidden = d !== detail; });
    document.querySelectorAll(".box").forEach((b) => b.classList.toggle("selected", b.dataset.id === id));
    panel.hidden = false;
    detail.querySelector("h2").focus();
    history.replaceState(null, "", "#" + id);
    highlight();
  }

  function close() {
    panel.hidden = true;
    const box = selected && document.getElementById("box-" + selected);
    selected = null;
    document.querySelectorAll(".box.selected").forEach((b) => b.classList.remove("selected"));
    history.replaceState(null, "", location.pathname);
    highlight();
    if (box) box.focus();
  }

  document.addEventListener("click", (event) => {
    const target = event.target.closest(".box, .go, .close");
    if (!target) return;
    if (target.classList.contains("close")) return close();
    open(target.dataset.id || target.dataset.go);
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) close(); });
  window.addEventListener("resize", draw);
  draw();
  if (location.hash.length > 1) open(decodeURIComponent(location.hash.slice(1)));
})();
`;
