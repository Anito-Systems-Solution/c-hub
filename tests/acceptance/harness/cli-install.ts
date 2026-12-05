// The `chub` CLI as a user gets it: packed from packages/cli and installed globally into a temporary prefix.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linesFor, onScenarioFailure, repoRoot } from "./failure-bundle.js";
import { collectLogs, type LogText } from "./secret-leak-check.js";

const homes: string[] = [];

/** The CLI's log files (`~/.chub/logs/*.jsonl`) in every isolated HOME this file created. */
function cliLogs(): LogText[] {
  return homes.flatMap((home) => {
    const folder = join(home, ".chub", "logs");
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => ({ source: `cli log ${join(folder, name)}`, text: readFileSync(join(folder, name), "utf8") }));
  });
}

/** A fresh, empty HOME whose CLI logs the harness collects for the leak check and the failure bundle. */
export function isolatedHome(): string {
  if (homes.length === 0) {
    collectLogs(cliLogs);
    onScenarioFailure((dir, ids) => {
      const lines = cliLogs().flatMap(({ text }) => linesFor(text, ids));
      if (lines.length > 0) writeFileSync(join(dir, "cli.log.jsonl"), lines.map((line) => `${line}\n`).join(""));
    });
  }
  const home = mkdtempSync(join(tmpdir(), "chub-home-"));
  mkdirSync(join(home, ".chub", "logs"), { recursive: true });
  homes.push(home);
  return home;
}

export interface InstalledCli {
  /** Path of the installed `chub` executable. */
  chub: string;
  /** An isolated HOME to run it with. */
  home: string;
}

/** Packs `c-hub` with pnpm and installs the tarball with `npm i -g --prefix` into a temporary prefix. */
export function installCli(): InstalledCli {
  const manifest = JSON.parse(readFileSync(join(repoRoot, "packages/cli/package.json"), "utf8")) as { name: string };
  const packed = mkdtempSync(join(tmpdir(), "chub-pack-"));
  execFileSync("pnpm", ["--filter", manifest.name, "pack", "--pack-destination", packed], { cwd: repoRoot });
  const tarball = readdirSync(packed).find((name) => name.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`pnpm pack of ${manifest.name} produced no tarball in ${packed}`);
  const prefix = mkdtempSync(join(tmpdir(), "chub-prefix-"));
  execFileSync("npm", ["i", "-g", "--prefix", prefix, join(packed, tarball)], { stdio: "pipe" });
  const chub = join(prefix, "bin", "chub");
  if (!existsSync(chub)) throw new Error(`the packed package ${manifest.name} (${tarball}) has no working "chub" bin`);
  return { chub, home: isolatedHome() };
}
