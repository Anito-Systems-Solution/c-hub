import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { jsonLines, repoRoot } from "./repo-fixture.js";

export interface GhCall {
  args: string[];
  input: string;
}

/**
 * A `gh` that answers from `recording` (gh-replay.mjs) first on PATH: `env` runs a script against it, `calls()` lists
 * every `gh` call the script made, in order.
 */
export function ghReplay(recording: string): { env: Record<string, string>; calls: () => GhCall[] } {
  const bin = mkdtempSync(join(tmpdir(), "chub-gh-"));
  const log = join(bin, "calls.jsonl");
  writeFileSync(log, "");
  const gh = join(bin, "gh");
  writeFileSync(gh, `#!/bin/sh\nexec node "${join(repoRoot, "tests/acceptance/M0/gh-replay.mjs")}" "$@"\n`);
  chmodSync(gh, 0o755);
  const env = { PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, GH_RECORDING: recording, GH_CALLS: log };
  return { env, calls: () => jsonLines(readFileSync(log, "utf8")) as unknown as GhCall[] };
}
