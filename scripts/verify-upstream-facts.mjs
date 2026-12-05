#!/usr/bin/env node
// Reality tests for the unified system design.
// Every assertion is an upstream fact the design depends on, checked against the
// actual source at the pinned commits. If one fails, upstream changed: re-verify
// the design section named in `dep` before rebasing the vendored copy.
//
// Usage: node scripts/verify-upstream-facts.mjs [dir containing ai-memory/ graphify/ floorplan/]
//        (defaults to ./reference at the project root)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.argv[2] || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../reference");
if (!fs.existsSync(ROOT)) {
  console.error(`reference repos not found at ${ROOT}`);
  process.exit(2);
}
const P = (...p) => path.join(ROOT, ...p);
const read = (...p) => fs.readFileSync(P(...p), "utf8");
const exists = (...p) => fs.existsSync(P(...p));
const head = (repo) =>
  execFileSync("git", ["-C", P(repo), "rev-parse", "--short", "HEAD"])
    .toString()
    .trim();

const PINS = { "ai-memory": "cceb659", graphify: "32836e2", floorplan: "94f81b4" };
const tests = [];
const t = ([repo, dep], name, fn) => tests.push({ repo, dep, name, fn });
const ok = (c, msg) => {
  if (!c) throw new Error(msg || "assertion failed");
};

// ---------------- pins ----------------
for (const [repo, sha] of Object.entries(PINS))
  t([repo, "§Build plan / pins"], `checked out at pinned commit ${sha}`, () =>
    ok(head(repo).startsWith(sha), `HEAD is ${head(repo)}`),
  );

// ---------------- ai-memory ----------------
t(["ai-memory", "§Language strategy"], "Rust workspace v3.7.2 with the 10 shipping crates", () => {
  const c = read("ai-memory", "Cargo.toml");
  ok(/version = "3\.7\.2"/.test(c), "version != 3.7.2");
  for (const k of ["core", "store", "wiki", "mcp", "hooks", "llm", "consolidate", "web", "cli", "workstream"])
    ok(c.includes(`"crates/ai-memory-${k}"`), `missing crate ${k}`);
});
t(["ai-memory", "§Runtime"], "daemon binds 127.0.0.1:49374 by default", () =>
  ok(read("ai-memory", "crates/ai-memory-cli/src/config.rs").includes('DEFAULT_BIND: &str = "127.0.0.1:49374"')),
);
t(["ai-memory", "§Runtime"], "one server per data dir (.serve.lock)", () =>
  ok(read("ai-memory", "crates/ai-memory-cli/src/commands/serve.rs").includes(".serve.lock")),
);
t(["ai-memory", "§Surfaces / MCP"], "core MCP profile is exactly 8 tools", () => {
  const m = read("ai-memory", "crates/ai-memory-mcp/src/server.rs").match(/CORE_MCP_TOOL_NAMES: \[&str; (\d+)\]/);
  ok(m && m[1] === "8", `core profile size ${m && m[1]}`);
});
t(
  ["ai-memory", "§Old-map audit #2 (write path is proven)"],
  "batch write + write-target preflight MCP tools exist",
  () => {
    const s = read("ai-memory", "crates/ai-memory-mcp/src/server.rs");
    for (const n of ["memory_write_pages_batch", "memory_resolve_write_target", "memory_patch_page", "memory_briefing"])
      ok(s.includes(`"${n}"`) || s.includes(`fn ${n}`), `missing tool ${n}`);
  },
);
t(["ai-memory", "§Old-map audit #2"], "HTTP admin write route exists", () =>
  ok(read("ai-memory", "crates/ai-memory-mcp/src/admin.rs").includes("/admin/write-page")),
);
t(["ai-memory", "§Data / two databases"], "SQLite is bundled rusqlite (C SQLite with FTS5)", () =>
  ok(/rusqlite\s*=\s*\{[^}]*bundled/.test(read("ai-memory", "Cargo.toml")), "rusqlite bundled not found"),
);
t(
  ["ai-memory", "§Data / two databases"],
  "≥118 refinery migrations (V01..V118) — own code DB avoids numbering clashes",
  () => {
    const v = fs
      .readdirSync(P("ai-memory", "crates/ai-memory-store/migrations"))
      .map((f) => +((f.match(/^V(\d+)__/) || [])[1] || 0));
    ok(Math.max(...v) >= 118, `max migration V${Math.max(...v)}`);
  },
);
t(
  ["ai-memory", "§Linker (sessions → files)"],
  "observations can carry a file path (V99) but it is OFF by default — the fork must enable it",
  () => {
    ok(
      fs
        .readdirSync(P("ai-memory", "crates/ai-memory-store/migrations"))
        .some((f) => /^V99__observation_file_path/.test(f)),
      "no V99 migration",
    );
    const c = read("ai-memory", "crates/ai-memory-cli/src/config.rs");
    ok(
      /Off by default\s*\n\s*\/\/\/ \(`AI_MEMORY_INGEST__INDEX_FILE_PATHS`\)\.\s*\n\s*pub index_file_paths: bool/.test(
        c,
      ),
      "index_file_paths is no longer documented as off by default",
    );
    ok(c.includes("fn ingest_index_file_paths_defaults_off_and_loads_from_file"), "default-off test is gone");
  },
);
t(
  ["ai-memory", "§Overlap: change detection"],
  "the built-in watcher watches the wiki only (a repo watcher is new code)",
  () =>
    ok(
      /markdown file under the wiki root/.test(read("ai-memory", "crates/ai-memory-wiki/src/watcher.rs").slice(0, 800)),
    ),
);
t(["ai-memory", "§Fork seams"], "MCP tool profiles are a closed enum {Full, Core}", () => {
  const m = read("ai-memory", "crates/ai-memory-mcp/src/server.rs").match(/pub enum McpToolProfile \{([\s\S]*?)\n\}/);
  ok(m, "enum not found");
  const variants = (m[1].match(/^\s{4}[A-Z]\w*,?$/gm) || []).map((v) => v.trim().replace(",", ""));
  ok(variants.join() === "Full,Core", `variants: ${variants.join()}`);
});
t(
  ["ai-memory", "§Fork rules (don't rename crates)"],
  "most .rs files reference ai_memory_ — renaming would conflict on every rebase",
  () => {
    const out = execFileSync("git", ["-C", P("ai-memory"), "grep", "-l", "ai_memory_", "--", "*.rs"])
      .toString()
      .trim()
      .split("\n");
    const all = execFileSync("git", ["-C", P("ai-memory"), "ls-files", "--", "*.rs"])
      .toString()
      .trim()
      .split("\n");
    ok(out.length / all.length > 0.6, `${out.length}/${all.length}`);
  },
);
t(
  ["ai-memory", "§Language strategy (fork, not library)"],
  "CLI crate exposes only run()/failure_report() — composition root is private",
  () => {
    const pubs = (read("ai-memory", "crates/ai-memory-cli/src/lib.rs").match(/^pub (async )?fn \w+/gm) || []).map((s) =>
      s.replace(/^pub (async )?fn /, ""),
    );
    ok(pubs.includes("run") && pubs.length <= 3, `pub fns: ${pubs.join(",")}`);
  },
);
t(["ai-memory", "§Surfaces / hooks"], "native OpenCode hook integration exists", () =>
  ok(exists("ai-memory", "hooks", "opencode")),
);
t(["ai-memory", "§Identity"], "project-identity parity fixture exists", () =>
  ok(exists("ai-memory", "crates/ai-memory-core/fixtures/remote_identity_cases.json")),
);

// ---------------- graphify ----------------
t(["graphify", "§Pins"], "AST cache schema is 62 (bumps whenever extractor semantics change)", () =>
  ok(/_AST_CACHE_SCHEMA = 62\b/.test(read("graphify", "graphify/cache.py"))),
);
t(["graphify", "§Ingest graph.json"], "graph.json schema version is 1", () =>
  ok(/GRAPH_SCHEMA_VERSION = 1\b/.test(read("graphify", "graphify/export.py"))),
);
t(["graphify", "§Data model"], "confidence labels are EXTRACTED / INFERRED / AMBIGUOUS", () => {
  const v = read("graphify", "graphify/validate.py");
  for (const c of ["EXTRACTED", "INFERRED", "AMBIGUOUS"]) ok(v.includes(`"${c}"`), `missing ${c}`);
});
t(["graphify", "§Ingest graph.json"], "direction-preserving loader paths.load_node_link_graph exists", () =>
  ok(/def load_node_link_graph\(/.test(read("graphify", "graphify/paths.py"))),
);
t(["graphify", "§Identity (ambiguity is data)"], "ambiguous lookups exit 3", () =>
  ok(/EXIT_AMBIGUOUS\s*=\s*3\b/.test(read("graphify", "graphify/cli.py"))),
);
t(
  ["graphify", "§Old-map audit #7 (Louvain by default)"],
  "Leiden (graspologic) is an optional extra, not a core dependency",
  () => {
    const p = read("graphify", "pyproject.toml");
    const core = (p.match(/^dependencies\s*=\s*\[([\s\S]*?)^\]/m) || ["", ""])[1];
    ok(!/graspologic/.test(core), "graspologic is a core dependency");
    ok(/leiden\s*=\s*\[[^\]]*graspologic/.test(p), "no [leiden] extra");
  },
);
t(["graphify", "§Worker / packaging"], "requires Python >=3.11.5,<3.15", () =>
  ok(read("graphify", "pyproject.toml").includes('requires-python = ">=3.11.5,<3.15"')),
);
t(["graphify", "§Worker determinism"], "CLI re-execs with PYTHONHASHSEED=0 (library callers must set it)", () =>
  ok(read("graphify", "graphify/__main__.py").includes("PYTHONHASHSEED")),
);
t(["graphify", "§LLM gateway"], "GRAPHIFY_BACKEND switch exists (none = code-only)", () =>
  ok(/GRAPHIFY_BACKEND/.test(read("graphify", "graphify/cli.py") + read("graphify", "graphify/llm.py"))),
);
t(["graphify", "§LLM gateway"], "OpenAI backend honours OPENAI_BASE_URL (point it at /llm/v1)", () =>
  ok(/OPENAI_BASE_URL points the backend at any OpenAI-compatible server/.test(read("graphify", "graphify/llm.py"))),
);
t(
  ["graphify", "§Worker sandbox"],
  "without GRAPHIFY_BACKEND, Graphify probes the ambient environment for API keys",
  () => ok(/Otherwise the ambient environment is probed/.test(read("graphify", "graphify/llm.py"))),
);
t(["graphify", "§Worker pool (one process per project)"], "GRAPHIFY_OUT is read once at import time", () =>
  ok(/read\s+once at import time/.test(read("graphify", "graphify/paths.py").slice(0, 2000))),
);
t(["graphify", "§Worker"], "scan root is a ContextVar (not the reason for per-project processes)", () =>
  ok(/from contextvars import ContextVar/.test(read("graphify", "graphify/extractors/base.py"))),
);
t(
  ["graphify", "§Vendor patches"],
  "incremental rebuild lives only in private watch._rebuild_code_inner (patch target)",
  () => {
    const w = read("graphify", "graphify/watch.py");
    ok(/^def _rebuild_code_inner\(/m.test(w), "patch target moved");
  },
);
t(["graphify", "§Licenses"], "ships LICENSE (Apache-2.0), LICENSE-MIT and NOTICE", () =>
  ok(exists("graphify", "LICENSE") && exists("graphify", "LICENSE-MIT") && exists("graphify", "NOTICE")),
);
t(["graphify", "§Worker"], "library entry points extract(root=) and build_from_json exist", () => {
  ok(/def extract\([^)]*\*[^)]*root/s.test(read("graphify", "graphify/extract.py")), "extract(*, root=) not found");
  ok(/def build_from_json\(/.test(read("graphify", "graphify/build.py")), "build_from_json not found");
});
t(["graphify", "§Overlap: hooks"], "Graphify installs its own git hooks (must be disabled in the product)", () =>
  ok(/post-commit/.test(read("graphify", "graphify/hooks.py"))),
);
t(["graphify", "§Parity"], "per-language fixtures exist (≥60 entries)", () =>
  ok(fs.readdirSync(P("graphify", "tests/fixtures")).length >= 60),
);

// ---------------- floorplan ----------------
t(["floorplan", "§Worker / packaging"], "zero npm dependencies", () => {
  const p = JSON.parse(read("floorplan", "package.json"));
  ok(!p.dependencies || Object.keys(p.dependencies).length === 0, "has dependencies");
});
t(["floorplan", "§Ingest map"], "derived map schema is floorplan/graph@1 (undocumented; defined in build.mjs)", () =>
  ok(read("floorplan", "skills/floorplan/scripts/build.mjs").includes("floorplan/graph@1")),
);
t(["floorplan", "§Worker"], "unattended mode switch FLOORPLAN_UNATTENDED", () =>
  ok(read("floorplan", "skills/floorplan/scripts/lib/common.mjs").includes("FLOORPLAN_UNATTENDED")),
);
t(["floorplan", "§LLM jobs"], "workflow@1 defines exactly five LLM jobs", () => {
  const w = JSON.parse(read("floorplan", "skills/floorplan/workflow.json"));
  ok(JSON.stringify(w).includes("floorplan/workflow@1"), "not workflow@1");
  const jobs = Object.keys(w.jobs || {})
    .sort()
    .join();
  ok(jobs === "architecture,descriptions,plain_language,recent_work,update_architecture", `jobs: ${jobs}`);
});
t(
  ["floorplan", "§Floorplan runs (subprocess, not library)"],
  "scan.mjs exports nothing and build.mjs only NODE_KINDS/EDGE_KINDS",
  () => {
    const ex = (f) =>
      (read("floorplan", "skills/floorplan/scripts", f).match(/^export\s+\w+\s+(\w+)/gm) || []).map((x) =>
        x.split(/\s+/).pop(),
      );
    ok(ex("scan.mjs").length === 0, `scan exports ${ex("scan.mjs")}`);
    ok(ex("build.mjs").sort().join() === "EDGE_KINDS,NODE_KINDS", `build exports ${ex("build.mjs")}`);
  },
);
t(["floorplan", "§Floorplan runs"], "build.mjs and scan.mjs accept --out (no MAP_DIR patch needed)", () => {
  ok(/--out <dir>/.test(read("floorplan", "skills/floorplan/scripts/build.mjs")), "build --out");
  ok(/args\.out/.test(read("floorplan", "skills/floorplan/scripts/scan.mjs")), "scan --out");
});
t(["floorplan", "§Scanner is heuristic"], "extractor is regex-based, not AST", () =>
  ok(/regex-based/i.test(read("floorplan", "skills/floorplan/scripts/lib/extract.mjs").slice(0, 400))),
);
t(["floorplan", "§Identity"], "route keys are 'METHOD path' as written (normalized only in the matcher)", () =>
  ok(/routeKey/.test(read("floorplan", "skills/floorplan/scripts/lib/names.mjs"))),
);
t(["floorplan", "§Overlap: UI"], "viewer server defaults to port 4378", () =>
  ok(/4378/.test(read("floorplan", "skills/floorplan/assets/serve.mjs"))),
);
t(["floorplan", "§Overlap: MCP"], "no MCP server and no hooks (enforced by a test)", () =>
  ok(exists("floorplan", "tests", "supply-chain.test.mjs")),
);
t(["floorplan", "§Parity"], "≥50 node:test files to serve as the port oracle", () =>
  ok(fs.readdirSync(P("floorplan", "tests")).filter((f) => f.endsWith(".test.mjs")).length >= 50),
);

// ---------------- run ----------------
let pass = 0,
  fail = 0;
for (const x of tests) {
  try {
    x.fn();
    pass++;
    console.log(`  PASS  [${x.repo}] ${x.name}`);
    // eslint-disable-next-line chub/silent-catch -- a failed check is reported as a FAIL line and fails the exit code
  } catch (e) {
    fail++;
    console.log(`  FAIL  [${x.repo}] ${x.name}\n        ${e.message}\n        re-check design ${x.dep}`);
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
