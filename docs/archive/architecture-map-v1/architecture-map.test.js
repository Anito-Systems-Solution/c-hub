#!/usr/bin/env node
// Tests for architecture-map.html: layout geometry + architecture laws.
// Usage: node architecture-map.test.js   (exit code 1 on any failure)
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "architecture-map.html"), "utf8");
const js = src.match(/<script>([\s\S]*?)<\/script>/)[1];
let failures = 0, passes = 0;
const results = [];
function check(group, name, problems) {
  const ok = problems.length === 0;
  ok ? passes++ : failures++;
  results.push({group, name, ok, problems});
}

// ---------- load data ----------
try { new Function(js); check("syntax", "script parses", []); }
catch (e) { check("syntax", "script parses", [e.message]); report(); }
const data = js.split("const SVG = document.getElementById")[0];
const M = eval(data + "\n;({VIEW,BANDS,RAILS,NODES,EDGES,CHANGES})");
const {VIEW, BANDS, RAILS, NODES, EDGES, CHANGES} = M;
const byId = Object.fromEntries(NODES.map(n => [n.id, n]));

// ---------- geometry helpers ----------
function anchor(a, b) {
  const acx=a.x+a.w/2, acy=a.y+a.h/2, bcx=b.x+b.w/2, bcy=b.y+b.h/2;
  const dx=bcx-acx, dy=bcy-acy;
  if (Math.abs(dy) >= Math.abs(dx)) return dy > 0 ? [[acx,a.y+a.h],[bcx,b.y]] : [[acx,a.y],[bcx,b.y+b.h]];
  return dx > 0 ? [[a.x+a.w,acy],[b.x,bcy]] : [[a.x,acy],[b.x+b.w,bcy]];
}
const ptsOf = e => e.via || anchor(byId[e.f], byId[e.t]);
const segsOf = e => { const p = ptsOf(e), s = []; for (let i=1;i<p.length;i++) s.push([p[i-1],p[i]]); return s; };
function segHitsRect(a, b, r) { // Liang–Barsky, strict interior
  const x0=a[0], y0=a[1], dx=b[0]-x0, dy=b[1]-y0;
  let t0=0, t1=1;
  const P=[-dx,dx,-dy,dy], Q=[x0-r.x, r.x+r.w-x0, y0-r.y, r.y+r.h-y0];
  for (let i=0;i<4;i++) {
    if (P[i]===0) { if (Q[i] <= 0) return false; }
    else { const t=Q[i]/P[i]; if (P[i]<0) { if (t>t1) return false; if (t>t0) t0=t; } else { if (t<t0) return false; if (t<t1) t1=t; } }
  }
  return t1 - t0 > 1e-6;
}
const shrink = (r, p) => ({x:r.x+p, y:r.y+p, w:r.w-2*p, h:r.h-2*p});
const rectsOverlap = (a, b, gap=0) => a.x < b.x+b.w+gap && b.x < a.x+a.w+gap && a.y < b.y+b.h+gap && b.y < a.y+a.h+gap;
function onBorder(p, r, tol=1) {
  const inX = p[0] >= r.x-tol && p[0] <= r.x+r.w+tol, inY = p[1] >= r.y-tol && p[1] <= r.y+r.h+tol;
  const onV = Math.abs(p[0]-r.x) <= tol || Math.abs(p[0]-(r.x+r.w)) <= tol;
  const onH = Math.abs(p[1]-r.y) <= tol || Math.abs(p[1]-(r.y+r.h)) <= tol;
  return inX && inY && (onV || onH);
}
function midpoint(pts) {
  let total=0; const segs=[];
  for (let i=1;i<pts.length;i++){ const L=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]); segs.push([pts[i-1],pts[i],L]); total+=L; }
  let d=total/2;
  for (const [a,b,L] of segs) { if (d<=L) { const r=d/L; return [a[0]+(b[0]-a[0])*r, a[1]+(b[1]-a[1])*r]; } d-=L; }
  return pts[pts.length-1];
}
const labelWidth = s => Math.max(28, s.length*6.1+10);
function labelBox(e) {
  const [mx,my] = midpoint(ptsOf(e)); const x = e.lx ?? mx, y = e.ly ?? my, w = labelWidth(e.l);
  return {x:x-w/2, y:y-15, w, h:14, who:`label "${e.l}" (${e.f}→${e.t})`};
}
const name = e => `${e.f}→${e.t}${e.l ? ` "${e.l}"` : ""}`;

// =====================================================================
// LAYOUT TESTS
// =====================================================================
{ // ids + endpoints
  const p = [], seen = new Set();
  for (const n of NODES) { if (seen.has(n.id)) p.push(`duplicate node id ${n.id}`); seen.add(n.id); }
  for (const e of EDGES) for (const id of [e.f, e.t]) if (!byId[id]) p.push(`${name(e)}: unknown node ${id}`);
  check("layout", "unique ids, all edge endpoints exist", p);
}
{ // edges start/end on the right boxes
  const p = [];
  for (const e of EDGES) {
    const pts = ptsOf(e);
    if (!onBorder(pts[0], byId[e.f])) p.push(`${name(e)} starts at ${pts[0]} — not on ${e.f}'s border`);
    if (!onBorder(pts[pts.length-1], byId[e.t])) p.push(`${name(e)} ends at ${pts[pts.length-1]} — not on ${e.t}'s border`);
  }
  check("layout", "every edge attaches to its own source and target boxes", p);
}
{ // orthogonal routing (no diagonal segments in explicit routes)
  const p = [];
  for (const e of EDGES) for (const [a,b] of segsOf(e)) if (a[0]!==b[0] && a[1]!==b[1] && e.via) p.push(`${name(e)} has a diagonal segment ${a}→${b}`);
  check("layout", "explicit routes are orthogonal", p);
}
{ // nodes: no overlap, inside a band, inside canvas
  const p = [];
  for (let i=0;i<NODES.length;i++) for (let j=i+1;j<NODES.length;j++)
    if (rectsOverlap(NODES[i], NODES[j], 10)) p.push(`${NODES[i].id} and ${NODES[j].id} overlap or are <10px apart`);
  for (const n of NODES) {
    if (!BANDS.some(b => n.x>=b.x && n.y>=b.y && n.x+n.w<=b.x+b.w && n.y+n.h<=b.y+b.h)) p.push(`${n.id} is not fully inside any band`);
  }
  check("layout", "nodes don't overlap and sit inside their band", p);
}
{ // canvas bounds
  const p = [];
  for (const e of EDGES) for (const pt of ptsOf(e)) if (pt[0]<0||pt[1]<0||pt[0]>VIEW.w||pt[1]>VIEW.h) p.push(`${name(e)} point ${pt} outside canvas`);
  for (const e of EDGES.filter(e=>e.l)) { const b=labelBox(e); if (b.x<0||b.y<0||b.x+b.w>VIEW.w||b.y+b.h>VIEW.h) p.push(`${b.who} outside canvas`); }
  check("layout", "everything inside the canvas", p);
}
{ // no edge through an unrelated box
  const p = [];
  for (const e of EDGES) for (const [a,b] of segsOf(e)) for (const n of NODES) {
    if (n.id===e.f || n.id===e.t) continue;
    if (segHitsRect(a, b, shrink(n, 2))) p.push(`${name(e)} passes through ${n.id} (${n.title})`);
  }
  // also: edges must not re-enter their own endpoints mid-route
  for (const e of EDGES) { const s = segsOf(e); s.slice(1, -1).forEach(([a,b]) => {
    for (const id of [e.f, e.t]) if (segHitsRect(a, b, shrink(byId[id], 2))) p.push(`${name(e)} cuts through its own endpoint ${id}`);
  }); }
  check("layout", "no edge passes through an unrelated box", p);
}
{ // near-collinear overlapping segments of different edges (ambiguous lines)
  const p = [];
  const all = EDGES.flatMap((e,i) => segsOf(e).map(s => ({e, i, s})));
  for (let a=0;a<all.length;a++) for (let b=a+1;b<all.length;b++) {
    const A=all[a], B=all[b];
    if (A.i===B.i) continue;
    if (A.e.bus && A.e.bus===B.e.bus) continue;         // sharing a bus is intended
    const [a0,a1]=A.s, [b0,b1]=B.s;
    const aH=a0[1]===a1[1], bH=b0[1]===b1[1], aV=a0[0]===a1[0], bV=b0[0]===b1[0];
    let dist, ov;
    if (aH && bH) { dist=Math.abs(a0[1]-b0[1]); ov=Math.min(Math.max(a0[0],a1[0]),Math.max(b0[0],b1[0]))-Math.max(Math.min(a0[0],a1[0]),Math.min(b0[0],b1[0])); }
    else if (aV && bV) { dist=Math.abs(a0[0]-b0[0]); ov=Math.min(Math.max(a0[1],a1[1]),Math.max(b0[1],b1[1]))-Math.max(Math.min(a0[1],a1[1]),Math.min(b0[1],b1[1])); }
    else continue;
    if (dist < 8 && ov > 6) p.push(`${name(A.e)} and ${name(B.e)} run ${dist}px apart for ${ov}px`);
  }
  check("layout", "no two different edges run on top of each other (<8px)", p);
}
// label boxes
const LBOX = EDGES.filter(e=>e.l).map(e => ({...labelBox(e), e}));
for (const r of RAILS.filter(r=>r.label)) { const w=r.label.length*6.4+12; LBOX.push({x:r.x-w/2, y:r.y-12, w, h:14, who:`rail label "${r.label}"`, rail:r.id}); }
const BLAB = BANDS.flatMap(b => { const x=b.lx ?? b.x+19; return [
  {x, y:b.y+24-10, w:b.label.length*8.2, h:13, who:`band label "${b.label}"`},
  {x, y:b.y+40-10, w:b.note.length*5.8, h:13, who:`band note "${b.note}"`}]; });
{
  const p = [];
  for (const L of LBOX) for (const n of NODES) if (rectsOverlap(L, n)) p.push(`${L.who} overlaps node ${n.id}`);
  for (let i=0;i<LBOX.length;i++) for (let j=i+1;j<LBOX.length;j++) if (rectsOverlap(LBOX[i], LBOX[j], 2)) p.push(`${LBOX[i].who} overlaps ${LBOX[j].who}`);
  for (const L of LBOX) for (const B of BLAB) if (rectsOverlap(L, B, 2)) p.push(`${L.who} overlaps ${B.who}`);
  check("labels", "edge labels clear of nodes, band labels and each other", p);
}
{
  const p = [];
  for (const L of LBOX) for (const e of EDGES) {
    if (L.e === e) continue;                            // a label may sit on its own line
    if (L.e && L.e.bus && L.e.bus === e.bus) {          // or on its own bus stub
      const own = segsOf(L.e).map(s=>JSON.stringify(s));
      if (segsOf(e).every(s => own.includes(JSON.stringify(s)) || !segHitsRect(s[0], s[1], L))) continue;
    }
    if (L.rail && e.bus === L.rail) continue;
    for (const [a,b] of segsOf(e)) if (segHitsRect(a, b, L)) { p.push(`${L.who} is crossed by ${name(e)}`); break; }
  }
  check("labels", "no edge line crosses another edge's label", p);
}
{
  const p = [];
  for (const B of BLAB) {
    for (const n of NODES) if (rectsOverlap(B, n)) p.push(`${B.who} overlaps node ${n.id}`);
    for (const e of EDGES) for (const [a,b] of segsOf(e)) if (segHitsRect(a, b, B)) { p.push(`${B.who} crossed by ${name(e)}`); break; }
  }
  check("labels", "band labels readable (no nodes or edges through them)", p);
}

// =====================================================================
// ARCHITECTURE LAW TESTS
// =====================================================================
const FACT = new Set(["data","authored","memory","spike"]);
const out = id => EDGES.filter(e => e.f===id), inn = id => EDGES.filter(e => e.t===id);
const has = (f, t, k) => EDGES.some(e => e.f===f && e.t===t && (!k || e.k===k));
function reach(from, {kinds=null, without=null}={}) {
  const seen = new Set([from]), q=[from];
  while (q.length) { const x=q.shift(); for (const e of out(x)) {
    if (kinds && !kinds.has(e.k)) continue; if (e.t===without) continue;
    if (!seen.has(e.t)) { seen.add(e.t); q.push(e.t); } } }
  return seen;
}
const ENGINES = ["E1","E2","E3","E4","E5"];
const PRODUCERS = ["E1","E2","E3","E4","E5","S1","S2","S3","S4","S5","S6","S7","C10","C7","C4"];

check("law", "single writer: the only fact edge into the Store comes from the writer (C9)",
  inn("C3").filter(e => FACT.has(e.k) && e.f!=="C9").map(e => `${name(e)} writes the store directly`)
  .concat(inn("C3").some(e => e.f==="C9" && e.k==="data") ? [] : ["writer C9 → store C3 edge missing"]));

check("law", "identity gate: every producer reaches the Store only through Identity (C1)",
  PRODUCERS.filter(p => reach(p, {kinds:FACT}).has("C3") && reach(p, {kinds:FACT, without:"C1"}).has("C3"))
  .map(p => `${p} reaches the store without passing Identity`));

check("law", "every producer's facts actually reach the Store",
  PRODUCERS.filter(p => !reach(p, {kinds:FACT}).has("C3")).map(p => `${p} facts never reach the store`));

check("law", "linker sits on the write path (Identity → Linker → writer)",
  [has("C1","L1","data") ? null : "C1→L1 missing", has("L1","C9","data") ? null : "L1→C9 missing",
   reach("C1",{kinds:FACT,without:"L1"}).has("C3") ? "Identity can reach the store without the Linker" : null].filter(Boolean));

check("law", "engines never talk to each other",
  EDGES.filter(e => ENGINES.includes(e.f) && ENGINES.includes(e.t)).map(name));

check("law", "engines never write core state directly (only Ingest, or the memory bridge for ai-memory)",
  EDGES.filter(e => ENGINES.includes(e.f) && e.t.startsWith("C") && !(e.f==="E3" && e.t==="C10")).map(name)
  .concat(EDGES.filter(e => ENGINES.includes(e.f) && e.t==="N1" && e.bus!=="fact").map(e => `${name(e)} bypasses the fact bus`)));

check("law", "every engine receives run(ctx) inputs from the pipeline",
  ENGINES.filter(id => !has("C4", id)).map(id => `${id} has no pipeline input`));

check("law", "analyzers see the source code",
  has("S1","E4") ? [] : ["S1 → E4 missing"]);

check("law", "canonical model is a contract (validates; carries no data)",
  [...out("C2"), ...inn("C2")].filter(e => e.k !== "control").map(e => `${name(e)} is a ${e.k} edge`)
  .concat(has("C2","N1") ? [] : ["C2 does not validate at ingest"]));

const ROOT_TAGS = new Set(["CONTRACT","CONFIG","POLICY"]); // configuration roots by design
check("law", "every non-source node has an input (except CONTRACT/CONFIG/POLICY roots)",
  NODES.filter(n => !/^S/.test(n.id) && !ROOT_TAGS.has(n.tag) && !inn(n.id).length).map(n => `${n.id} ${n.title} has no input`));
check("law", "policy/config roots only emit control (they never carry facts)",
  NODES.filter(n => ROOT_TAGS.has(n.tag)).flatMap(n => out(n.id).filter(e => e.k !== "control").map(name)));

check("law", "graph compute loads from the store and persists via the write path",
  [has("C3","C7") ? null : "C3→C7 missing", has("C7","N1") ? null : "C7 results not persisted through ingest"].filter(Boolean));

check("law", "invalidation: pipeline reads the store's provenance index",
  has("C3","C4") ? [] : ["C3→C4 missing"]);

check("law", "governance reaches ingest, LLM network, session capture, exports and auth — and not only the store",
  ["N1","E5","E3","P6","P7"].filter(t => !has("C6", t)).map(t => `C6 → ${t} missing`)
  .concat(out("C6").every(e => e.t==="C3") ? ["governance only acts on the store"] : []));

check("law", "authored round-trip: proposals exist, only humans promote them, authored facts are imported",
  [has("S8","S2","authored") ? null : "S8 → S2 (accept) missing",
   inn("S8").length ? null : "nothing proposes into S8",
   inn("S2").filter(e => e.f!=="S8" && !e.f.startsWith("U")).map(e => `${name(e)} writes authored files without human accept`).join("; ") || null,
   has("U1","S2") ? null : "human cannot edit/accept authored files",
   reach("S2",{kinds:FACT}).has("C3") ? null : "authored overlays never reach the store"].filter(Boolean));

check("law", "overrides go to Identity (pins/renames) and Ingest (dismissals), not Governance",
  [has("S7","C1") ? null : "S7 → C1 missing", has("S7","N1") ? null : "S7 → N1 missing", has("S7","C6") ? "S7 → C6 still present" : null].filter(Boolean));

check("law", "artifact policy governs import and export",
  [has("C11","N1") ? null : "C11 → N1 missing", has("C11","P5") ? null : "C11 → P5 missing"].filter(Boolean));

check("law", "ai-memory write path is complete and marked as spike end-to-end",
  [EDGES.find(e => e.f==="P5" && e.t==="C10")?.k === "spike" ? null : "P5 → C10 missing or not spike",
   EDGES.find(e => e.f==="C10" && e.t==="E3")?.k === "spike" ? null : "C10 → E3 missing or not spike"].filter(Boolean));

check("law", "ai-memory native MCP stays registered for agents",
  has("E3","U2","memory") ? [] : ["E3 → U2 missing"]);

check("law", "projections read only through the query service (no direct store/memory reads)",
  EDGES.filter(e => e.t.startsWith("P") && e.f !== "C8" && !["C6","C11"].includes(e.f)).map(name)
  .concat(EDGES.some(e => e.f==="P2" && e.t==="C10") ? ["P2 still proxies the memory bridge"] : []));

check("law", "feedback loop: agents change code and generate sessions; humans author intent",
  [has("U2","S1") ? null : "U2 → S1 missing", has("U2","S3") ? null : "U2 → S3 missing",
   has("U1","S2") ? null : "U1 → S2 missing", has("U1","S7") ? null : "U1 → S7 missing"].filter(Boolean));

check("law", "consumers never write core state",
  EDGES.filter(e => e.f.startsWith("U") && !e.t.startsWith("S")).map(name));

check("law", "human receives the catch-up digest",
  has("P4","U1") ? [] : ["P4 → U1 missing"]);

check("law", "every source reaches a consumer and every consumer is fed by a source",
  [...NODES.filter(n=>/^S/.test(n.id) && ![...reach(n.id)].some(x=>x.startsWith("U"))).map(n=>`${n.id} reaches no consumer`),
   ...NODES.filter(n=>/^U/.test(n.id) && !NODES.some(s=>/^S/.test(s.id) && reach(s.id).has(n.id))).map(n=>`${n.id} not fed by any source`)]);

check("law", "Leiden ownership is split (per-repo in codegraph, cross-repo in graph compute)",
  [byId.E1.lines.join(" ").includes("per-repo") ? null : "E1 does not state per-repo",
   byId.C7.lines.join(" ").includes("cross-repo") ? null : "C7 does not state cross-repo"].filter(Boolean));

check("law", "every change-table fix is referenced by at least one edge",
  CHANGES.map(c => c[0]).filter(n => n !== 10 && !EDGES.some(e => (e.chg||[]).includes(n))).map(n => `fix ${n} has no edge`));

// ---------- report ----------
report();
function report() {
  let last = "";
  for (const r of results) {
    if (r.group !== last) { console.log(`\n[${r.group}]`); last = r.group; }
    console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
    if (!r.ok) r.problems.slice(0, 12).forEach(p => console.log(`        - ${p}`)),
      r.problems.length > 12 && console.log(`        … ${r.problems.length-12} more`);
  }
  const n = typeof NODES !== "undefined" ? NODES.length : "?", m = typeof EDGES !== "undefined" ? EDGES.length : "?";
  console.log(`\n${passes} passed, ${failures} failed · ${n} nodes · ${m} edges`);
  process.exit(failures ? 1 : 0);
}
