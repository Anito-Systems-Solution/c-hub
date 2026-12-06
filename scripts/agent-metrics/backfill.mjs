#!/usr/bin/env node
// One-off backfill (#299, plan #297): the metrics records of autopilot runs from before the record existed, so the
// scorecard has history from day one. It downloads every unexpired `session-<issue>` and `autopilot-cost` artifact
// and prints one JSON line per run: the run's old `cost.json` fields, plus the metrics parsed from its transcript.
//
//   node scripts/agent-metrics/backfill.mjs [--dir <folder>]   download into <folder> (default: a temp folder)
//   node scripts/agent-metrics/backfill.mjs --from <folder>    read artifacts already downloaded there
//
// A downloaded artifact is a folder `<artifact name>@<run id>` holding the artifact's files.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { autopilotRecord } from "./record.mjs";

/** One record per run in a folder of downloaded artifacts, oldest run first. */
export function backfillFrom(dir) {
  const runs = new Map();
  for (const name of readdirSync(dir).sort()) {
    const match = /^(session-(\d+)|autopilot-cost)@(\d+)$/.exec(name);
    if (!match) continue;
    const [, artifact, issue, runId] = match;
    const run = runs.get(runId) ?? {};
    runs.set(runId, run);
    const folder = join(dir, name);
    if (artifact === "autopilot-cost") {
      const file = join(folder, "cost.json");
      if (existsSync(file)) run.cost = JSON.parse(readFileSync(file, "utf8"));
    } else {
      const execution = readdirSync(folder).find((f) => f.endsWith(".json"));
      if (execution) run.session = autopilotRecord(join(folder, execution), { issue: Number(issue), runId });
    }
  }
  return [...runs]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([runId, { cost, session }]) => {
      // The run's own cost.json has the effort and step; the transcript adds the metrics it never recorded.
      const metrics = { ...session };
      delete metrics.effort; // a transcript doesn't know the effort it ran at, and backfill can't know the outcome
      delete metrics.outcome;
      return { run_id: runId, ...metrics, ...cost, backfilled: true };
    });
}

function download(dir) {
  const repo =
    process.env.GITHUB_REPOSITORY ?? gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
  const listing = gh([
    "api",
    "--paginate",
    `repos/${repo}/actions/artifacts?per_page=100`,
    "--jq",
    '.artifacts[] | select(.expired | not) | select(.name | test("^(session-[0-9]+|autopilot-cost)$")) | "\\(.id) \\(.name) \\(.workflow_run.id)"',
  ]);
  for (const line of listing.split("\n").filter(Boolean)) {
    const [id, name, runId] = line.split(" ");
    downloadArtifact(repo, id, join(dir, `${name}@${runId}`));
  }
}

/** Downloads artifact <id> and unzips it into <folder>, unless that folder is already there. */
export function downloadArtifact(repo, id, folder) {
  if (existsSync(folder)) return;
  mkdirSync(folder, { recursive: true });
  const zip = `${folder}.zip`;
  writeFileSync(zip, execFileSync("gh", ["api", `repos/${repo}/actions/artifacts/${id}/zip`], { maxBuffer: 1 << 30 }));
  execFileSync("unzip", ["-o", "-q", zip, "-d", folder]);
}

const gh = (args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 }).trim();

function main(argv) {
  const { values } = parseArgs({ args: argv, options: { dir: { type: "string" }, from: { type: "string" } } });
  let dir = values.from;
  if (!dir) {
    dir = values.dir ?? mkdtempSync(join(tmpdir(), "agent-metrics-backfill-"));
    mkdirSync(dir, { recursive: true });
    download(dir);
    process.stderr.write(`Artifacts in ${dir}\n`);
  }
  if (!existsSync(dir)) {
    process.stderr.write(`No folder at ${dir}. Pass --from <folder of downloaded artifacts>, or --dir to download.\n`);
    return 1;
  }
  const records = backfillFrom(dir);
  for (const record of records) process.stdout.write(`${JSON.stringify(record)}\n`);
  process.stderr.write(`${records.length} runs\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exitCode = main(process.argv.slice(2));
