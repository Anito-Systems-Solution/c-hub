// The system map's library (#282): loads docs/agents/map.json and the files it must agree with, reads GitHub's
// milestones, Specs and Tickets through one seam, works out each component's status, and runs every check.
// scripts/map.mjs (the `map` and `check:map` CLI) and the HTML renderer import it.
//
// GitHub is read through a reader from autopilot-github.mjs: live `gh api`, or a recording keyed by the path after
// `repos/{owner}/{repo}/`, so tests feed fixtures and the rules stay pure functions over data.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { allPages } from "./autopilot-github.mjs";
import { githubMismatches } from "./map-checks-github.mjs";
import { CODE_ROOTS, localMismatches, matchesGlob } from "./map-checks.mjs";

export { matchesGlob } from "./map-checks.mjs";

const MAP = "docs/agents/map.json";
const SCHEMA = "docs/agents/map.schema.json";

const text = (root, path) => readFileSync(join(root, path), "utf8");
const json = (root, path) => JSON.parse(text(root, path));

/** The map itself, parsed (not checked: `mapMismatches` does that). */
export const loadMap = (root) => json(root, MAP);

const SUPERSEDED = /^(?:\*\*)?status(?:\*\*)?:?.*\bsuperseded\b|^superseded by\b/im;

function readAdrs(root) {
  return readdirSync(join(root, "docs/adr"))
    .filter((file) => /^\d{4}-.*\.md$/.test(file))
    .map((file) => ({ id: file.slice(0, 4), isSuperseded: SUPERSEDED.test(text(root, `docs/adr/${file}`)) }));
}

const cells = (row) => row.split("|").slice(1, -1);
const backticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map(([, value]) => value);

/** The register's rows: `| n | requirement | delivered by | map components |`; a dropped one says "dropped". */
function readRequirements(root) {
  return text(root, "docs/requirements.md")
    .split("\n")
    .filter((line) => /^\|\s*\d+\s*\|/.test(line))
    .map((line) => {
      const [number, requirement = "", , components = ""] = cells(line);
      return {
        number: Number(number),
        isDropped: /\bdropped\b/i.test(requirement),
        components: backticked(components),
      };
    });
}

/** The `| Id | Name | Layer | Owns |` table under architecture.md's `## Components`. */
function readArchitecture(root) {
  const section = /^## Components\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text(root, "docs/agents/architecture.md"));
  return (section?.[1] ?? "")
    .split("\n")
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) => {
      const [id = "", name = ""] = cells(line);
      return { id: backticked(id)[0] ?? id.trim(), name: name.trim() };
    });
}

const readGlossary = (root) => [...text(root, "GLOSSARY.md").matchAll(/^\*\*(.+?)\*\*:/gm)].map(([, term]) => term);
const readLiftingSections = (root) =>
  [...text(root, "docs/research/lifting-map.md").matchAll(/^#{2,4} (.+)$/gm)].map(([, heading]) => heading.trim());

/** Files added since `base` (a git ref), from `git diff`; null without a base. */
export function addedFiles(root, base) {
  if (!base) return null;
  const out = execFileSync("git", ["diff", "--name-only", "--diff-filter=A", `${base}...HEAD`], {
    cwd: root,
    encoding: "utf8",
  });
  return out.split("\n").filter(Boolean);
}

/** Every file under apps/, packages/, workers/ and hooks/ that git tracks or would track (ignored ones aren't). */
export function codeFiles(root) {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...CODE_ROOTS], {
    cwd: root,
    encoding: "utf8",
  });
  return out.split("\n").filter(Boolean);
}

/** Everything the offline rules read from the repo at `root`; `base` adds the files added since that ref. */
export function readLocalFacts(root, base) {
  return {
    map: loadMap(root),
    schema: json(root, SCHEMA),
    adrs: readAdrs(root),
    requirements: readRequirements(root),
    architecture: readArchitecture(root),
    glossary: readGlossary(root),
    liftingSections: readLiftingSections(root),
    addedFiles: addedFiles(root, base),
  };
}

const PAGE = "per_page=100";
const isLabelled = (issue, name) => issue.labels.some((label) => (label.name ?? label) === name);

/**
 * Milestones, Specs and Tickets from GitHub (`read` is a githubReader). A Ticket's `parent` is the Spec it is a
 * sub-issue of, or null; `isClaimed` means it has an assignee or the `in-progress` label.
 */
export function readGitHubFacts(read) {
  const milestones = allPages(read, `milestones?state=all&${PAGE}`).map((m) => ({ title: m.title }));
  const specIssues = allPages(read, `issues?labels=spec&state=all&${PAGE}`).filter((issue) => !issue.pull_request);
  const parents = new Map();
  for (const spec of specIssues) {
    for (const child of allPages(read, `issues/${spec.number}/sub_issues?${PAGE}`))
      parents.set(child.number, spec.number);
  }
  const tickets = allPages(read, `issues?labels=ticket&state=all&${PAGE}`)
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      isClaimed: issue.assignees.length > 0 || isLabelled(issue, "in-progress"),
      milestone: issue.milestone?.title ?? null,
      parent: parents.get(issue.number) ?? null,
    }));
  const specs = specIssues.map((s) => ({ number: s.number, title: s.title, milestone: s.milestone?.title ?? null }));
  return { milestones, specs, tickets };
}

/** Every mismatch, with the GitHub rules only when `facts.github` is there (`--offline` leaves it out). */
export function mapMismatches(facts) {
  const local = localMismatches(facts);
  if (!facts.github || local.some((m) => m.rule === "schema")) return local;
  return [...local, ...githubMismatches(facts)];
}

/** `built` (all Tickets closed), `in progress` (some closed or claimed), `planned`; `unknown` offline. */
export function componentStatus(tickets, hasGitHub) {
  if (!hasGitHub) return "unknown";
  if (tickets.length === 0) return "planned";
  const closed = tickets.filter((t) => t.state === "closed").length;
  if (closed === tickets.length) return "built";
  return closed > 0 || tickets.some((t) => t.isClaimed) ? "in progress" : "planned";
}

const unique = (values) =>
  [...new Set(values.filter((value) => value !== null))].sort((a, b) =>
    String(a).localeCompare(String(b), "en", { numeric: true }),
  );

/**
 * Each component with what's derived about it: its Tickets as GitHub has them (number, title, state; title and
 * state null offline), its milestones and Specs (from those Tickets), status, dependents, and whether any of its
 * code exists (`files` from codeFiles).
 */
export function componentViews(facts, files) {
  const byNumber = new Map((facts.github?.tickets ?? []).map((t) => [t.number, t]));
  return facts.map.components.map((c) => {
    const tickets = c.tickets.map(
      (n) =>
        byNumber.get(n) ?? { number: n, title: null, state: null, isClaimed: false, milestone: null, parent: null },
    );
    return {
      ...c,
      tickets,
      status: componentStatus(tickets, Boolean(facts.github)),
      milestones: unique(tickets.map((t) => t.milestone)),
      specs: unique(tickets.map((t) => t.parent)),
      dependents: facts.map.components.filter((other) => other.depends_on.includes(c.id)).map((other) => other.id),
      hasCode: files.some((file) => c.paths.some((glob) => matchesGlob(file, glob))),
    };
  });
}
