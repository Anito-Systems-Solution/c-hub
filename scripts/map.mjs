#!/usr/bin/env node
// The system map for agents (#282): what's being built, its live status from GitHub, and whether everything agrees.
//
//   show [<id>] [--json]                     `pnpm map`: a table of every component (id, layer, status, milestone,
//                                            whether its code exists); with <id>, one component in full
//   show --ticket <n> [--json]               the component that lists Ticket #<n>, in full; exit 2 if none does
//   check [--offline] [--base <ref>] [--json]
//                                            `pnpm check:map`: every rule in map-checks*.mjs; exit 1 with the exact
//                                            mismatches. --offline skips the GitHub rules; --base also checks that
//                                            every file added since <ref> is covered by some component's paths
//
// Both read GitHub through `gh api repos/$GITHUB_REPOSITORY/<path>`, or, with `--from <recording>`, from a recording
// keyed by that <path> (autopilot-github.mjs). Exit 2 is an unexpected error (bad arguments, GitHub failing).
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { githubReader, log } from "./autopilot-github.mjs";
import { codeFiles, componentViews, mapMismatches, readGitHubFacts, readLocalFacts } from "./map-lib.mjs";

const root = resolve(import.meta.dirname, "..");
const dash = (list) => (list.length > 0 ? list.join(", ") : "-");

/** The `pnpm map` table: one padded row per component. */
function formatTable(views) {
  const codeCell = (view) => {
    if (view.paths.length === 0) return "-";
    return view.hasCode ? "yes" : "no";
  };
  const rows = [
    ["ID", "LAYER", "STATUS", "MILESTONE", "CODE"],
    ...views.map((v) => [v.id, v.layer, v.status, dash(v.milestones), codeCell(v)]),
  ];
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
  return rows
    .map((row) =>
      row
        .map((cell, i) => cell.padEnd(widths[i]))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

/** `pnpm map <id>`: one component with its Tickets, dependencies, dependents, code paths, ADRs and requirements. */
function formatComponent(view) {
  const ticket = (t) => `  #${t.number}  ${t.title ?? "(not a ticket issue on GitHub)"}  ${t.state ?? ""}`.trimEnd();
  const lifts = view.lifted_from.map((lift) => `${lift.upstream} (${lift.section})`);
  return [
    `${view.id}  ${view.name}`,
    `Layer: ${view.layer}   Status: ${view.status}`,
    `Owns: ${view.owns}`,
    `Milestones: ${dash(view.milestones)}   Specs: ${dash(view.specs.map((n) => `#${n}`))}`,
    "Tickets:",
    ...(view.tickets.length > 0 ? view.tickets.map(ticket) : ["  -"]),
    `Depends on: ${dash(view.depends_on)}`,
    `Dependents: ${dash(view.dependents)}`,
    `Paths (code exists: ${view.hasCode ? "yes" : "no"}):`,
    ...(view.paths.length > 0 ? view.paths.map((glob) => `  ${glob}`) : ["  -"]),
    `ADRs: ${dash(view.adrs)}`,
    `Requirements: ${dash(view.requirements.map(String))}`,
    `Lifted from: ${dash(lifts)}`,
  ].join("\n");
}

/** The views `show` prints: all of them, the one with `id`, or the one listing Ticket `ticket`. */
function pick(views, id, ticket) {
  if (ticket !== undefined) {
    const owner = views.filter((view) => view.tickets.some((t) => String(t.number) === ticket.replace(/^#/, "")));
    if (owner.length === 0) throw new Error(`issue #${ticket} is in no component; \`pnpm map\` lists them`);
    return owner;
  }
  if (id === undefined) return views;
  const chosen = views.filter((view) => view.id === id);
  if (chosen.length === 0) throw new Error(`no component "${id}"; \`pnpm map\` lists them`);
  return chosen;
}

function show(options, [id]) {
  const facts = { ...readLocalFacts(root), github: readGitHubFacts(githubReader(options.from)) };
  const single = id !== undefined || options.ticket !== undefined;
  const chosen = pick(componentViews(facts, codeFiles(root)), id, options.ticket);
  if (options.json) return console.log(JSON.stringify(single ? chosen[0] : chosen, null, 2));
  return console.log(single ? formatComponent(chosen[0]) : formatTable(chosen));
}

function check(options) {
  const local = readLocalFacts(root, options.base);
  const github = options.offline ? null : readGitHubFacts(githubReader(options.from));
  const mismatches = mapMismatches({ ...local, github });
  log.info("map.checked", { mismatches: mismatches.length, offline: Boolean(options.offline) });
  if (options.json) console.log(JSON.stringify({ mismatches }, null, 2));
  else if (mismatches.length === 0) console.log(`The map is in sync (${local.map.components.length} components).`);
  else console.log(mismatches.map((m) => `${m.rule}: ${m.message}`).join("\n"));
  process.exitCode = mismatches.length === 0 ? 0 : 1;
}

const COMMANDS = { show, check };

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      offline: { type: "boolean" },
      base: { type: "string" },
      from: { type: "string" },
      ticket: { type: "string" },
    },
  });
  const [command, ...rest] = positionals;
  if (!(command in COMMANDS))
    throw new Error(`usage: map.mjs show [<id> | --ticket <n>] | check [--offline] [--base <ref>]`);
  COMMANDS[command](values, rest);
}

try {
  main();
} catch (error) {
  log.error("map.failed", { error: { message: String(error.message ?? error) } });
  console.error(`map: ${error.message ?? error}`);
  process.exitCode = 2;
}
