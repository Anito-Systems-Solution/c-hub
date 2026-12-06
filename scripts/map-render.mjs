#!/usr/bin/env node
// `pnpm map:render <outDir> [--from <recording>]` (#282): writes <outDir>/index.html, the system map page the owner
// opens on GitHub Pages (.github/workflows/map-pages.yml). Facts come from the repo and from GitHub, as for
// `pnpm map`; when GitHub can't be read the page still renders from the repo alone, with a banner saying the live
// status is unavailable. The page itself is built by map-render-html.mjs, a pure function of these facts.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { githubReader, log } from "./autopilot-github.mjs";
import { codeFiles, componentViews, mapMismatches, readGitHubFacts, readLocalFacts } from "./map-lib.mjs";
import { renderMapPage } from "./map-render-html.mjs";

const root = resolve(import.meta.dirname, "..");
// The page only links to GitHub; outside Actions (no GITHUB_REPOSITORY) the links point at chub's own repo.
const DEFAULT_REPO = "Anito-Systems-Solution/c-hub";

/** GitHub's facts, or null and the reason when they can't be read (no token, rate limit, outage). */
function readGitHub(from) {
  try {
    return { github: readGitHubFacts(githubReader(from)), githubError: null };
  } catch (error) {
    const reason = String(error.message ?? error);
    log.warn("map.render.github_unavailable", { error: { message: reason } });
    return { github: null, githubError: reason };
  }
}

/** ADR id ("0001") to its file name under docs/adr/, for links. */
const adrFiles = () =>
  Object.fromEntries(
    readdirSync(join(root, "docs/adr"))
      .filter((file) => /^\d{4}-.*\.md$/.test(file))
      .map((file) => [file.slice(0, 4), file]),
  );

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: "string" } } });
  const [outDir] = positionals;
  if (!outDir) throw new Error("usage: map-render.mjs <outDir> [--from <recording>]");
  const { github, githubError } = readGitHub(values.from);
  const facts = { ...readLocalFacts(root), github };
  const html = renderMapPage({
    views: componentViews(facts, codeFiles(root)),
    mismatches: mapMismatches(facts),
    githubError,
    repo: process.env.GITHUB_REPOSITORY ?? DEFAULT_REPO,
    sha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    generatedAt: new Date().toISOString(),
    adrFiles: adrFiles(),
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "index.html"), html);
  log.info("map.rendered", { out: join(outDir, "index.html"), isLive: github !== null });
}

try {
  main();
} catch (error) {
  log.error("map.render.failed", { error: { message: String(error.message ?? error) } });
  console.error(`map-render: ${error.message ?? error}`);
  process.exitCode = 2;
}
