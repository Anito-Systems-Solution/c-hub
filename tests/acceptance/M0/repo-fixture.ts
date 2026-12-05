import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const repoRoot = resolve(import.meta.dirname, "../../..");

/** A file of this repo, read as UTF-8, by its path from the repo root. */
export function readRepoFile(path: string): string {
  return readFileSync(join(repoRoot, path), "utf8");
}

export interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a pnpm script the way CI does, as a child process in `cwd`. */
export function pnpm(cwd: string, args: string[]): CommandResult {
  const result = spawnSync("pnpm", ["--silent", ...args], { cwd, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function jsonLines(stdout: string): Record<string, unknown>[] {
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function initGit(dir: string): void {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "fixture"], { cwd: dir });
}

/** A temporary git repo with only the layout gate and the given committed files. */
export function gateOnlyRepo(files: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-layout-"));
  for (const path of [
    "package.json",
    "layout.config.json",
    "scripts/layout.mjs",
    "scripts/layout-rules.mjs",
    "scripts/log.mjs",
  ]) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(dir, path));
  }
  for (const path of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "export {};\n");
  }
  initGit(dir);
  return dir;
}

/** A temporary copy of every tracked or untracked-but-not-ignored file in the repo. */
export function repoCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-copy-"));
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  // A tracked file deleted in the working tree is still listed; skip it, as the gate does.
  for (const path of listed.split("\0").filter((path) => path && existsSync(join(repoRoot, path)))) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    const source = join(repoRoot, path);
    if (lstatSync(source).isSymbolicLink()) symlinkSync(readlinkSync(source), join(dir, path));
    else cpSync(source, join(dir, path));
  }
  initGit(dir);
  return dir;
}
