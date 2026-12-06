// The system map's test fixture (#282): `pnpm map` and `pnpm check:map` run on a copy of the files they read, with
// GitHub replayed from tests/fixtures/recorded/github/map/repo.json. Each test breaks one link and expects the exact
// mismatch.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pnpm, repoRoot } from "./repo-fixture.js";

export interface Mismatch {
  rule: string;
  message: string;
}
interface Component {
  id: string;
  name: string;
  tickets: number[];
  depends_on: string[];
  adrs: string[];
  requirements: number[];
  lifted_from: { upstream: string; section: string }[];
  [field: string]: unknown;
}
interface MapFile {
  cross_cutting_adrs: string[];
  components: Component[];
}
interface RecordedIssue {
  number: number;
  title: string;
  state: string;
  labels: { name: string }[];
  assignees: { login: string }[];
  milestone: { title: string } | null;
}
export type Recording = Record<string, { status: number; body: unknown[] }>;

const FILES = [
  "package.json",
  "scripts/map.mjs",
  "scripts/map-lib.mjs",
  "scripts/map-render.mjs",
  "scripts/map-render-html.mjs",
  "scripts/map-render-assets.mjs",
  "scripts/map-render-scorecard.mjs",
  "scripts/agent-metrics/scorecard.mjs",
  "scripts/agent-metrics/scorecard-stages.mjs",
  "scripts/map-checks.mjs",
  "scripts/map-checks-github.mjs",
  "scripts/map-schema.mjs",
  "scripts/autopilot-github.mjs",
  "scripts/log.mjs",
  "docs/agents/map.json",
  "docs/agents/map.schema.json",
  "docs/agents/architecture.md",
  "docs/requirements.md",
  "docs/research/lifting-map.md",
  "docs/adr",
  "GLOSSARY.md",
  "packages/core",
];
export const RECORDING = "recording.json";
export const TICKETS_PAGE_2 = "issues?labels=ticket&state=all&per_page=100&page=2";

const git = (cwd: string, args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
export const commit = (cwd: string) => {
  git(cwd, ["add", "-A"]);
  git(cwd, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fixture"]);
};

function editJson<T>(dir: string, path: string, edit: (value: T) => void): T {
  const value = JSON.parse(readFileSync(join(dir, path), "utf8")) as T;
  edit(value);
  writeFileSync(join(dir, path), JSON.stringify(value, null, 2));
  return value;
}
export const editText = (dir: string, path: string, edit: (text: string) => string) => {
  writeFileSync(join(dir, path), edit(readFileSync(join(dir, path), "utf8")));
};
export const editMap = (dir: string, edit: (map: MapFile) => void) => {
  editJson<MapFile>(dir, "docs/agents/map.json", edit);
};
export const editRecording = (dir: string, edit: (recording: Recording) => void) => {
  editJson<Recording>(dir, RECORDING, edit);
};
export const readMap = (dir: string) => JSON.parse(readFileSync(join(dir, "docs/agents/map.json"), "utf8")) as MapFile;
export const component = (map: MapFile, id: string) => {
  const found = map.components.find((c) => c.id === id);
  if (!found) throw new Error(`no component ${id}`);
  return found;
};
export const issuesOf = (recording: Recording, path: string) => recording[path]?.body as RecordedIssue[];

/**
 * A temporary git repo with the map, the files it must agree with, and the GitHub recording. The map's Tickets are
 * cut to those in the recording, so a Ticket added to the map after the recording was made doesn't fail these tests.
 */
export function mapRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-map-"));
  for (const path of FILES) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(dir, path), { recursive: true });
  }
  cpSync(join(repoRoot, "tests/fixtures/recorded/github/map/repo.json"), join(dir, RECORDING));
  const recording = JSON.parse(readFileSync(join(dir, RECORDING), "utf8")) as Recording;
  const recorded = new Set(
    Object.entries(recording)
      .filter(([path]) => path.startsWith("issues?labels=ticket"))
      .flatMap(([, page]) => (page.body as RecordedIssue[]).map((issue) => issue.number)),
  );
  editMap(dir, (map) => {
    for (const c of map.components) c.tickets = c.tickets.filter((n) => recorded.has(n));
  });
  git(dir, ["init", "-q"]);
  commit(dir);
  return dir;
}

export function checkMap(dir: string, args: string[] = []) {
  const result = pnpm(dir, ["check:map", "--json", ...args]);
  const output = result.stdout + result.stderr;
  const mismatches = result.status === 2 ? [] : (JSON.parse(result.stdout) as { mismatches: Mismatch[] }).mismatches;
  return { status: result.status, output, mismatches };
}
export const online = (dir: string) => checkMap(dir, ["--from", RECORDING]);
