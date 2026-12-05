// Drives the root compose.yaml for the server scenarios until M0-13's harness takes over.
import { execFileSync, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const project = "chub-acceptance";
export const baseUrl = "http://localhost:8080";
export const image = "chub-server:local";
export const network = `${project}_default`;

export function docker(args: string[]): string {
  return execFileSync("docker", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function compose(args: string[]): string {
  return docker(["compose", "-p", project, ...args]);
}

/** Runs a container to completion and returns its exit code and output. */
export function dockerRun(args: string[]): { status: number | null; output: string } {
  const result = spawnSync("docker", ["run", "--rm", ...args], { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

export function serverLog(container?: string): Record<string, unknown>[] {
  const output = container === undefined ? compose(["logs", "server", "--no-log-prefix"]) : docker(["logs", container]);
  return jsonLines(output);
}

export function psql(query: string): string[] {
  const output = compose(["exec", "-T", "postgres", "psql", "-U", "chub", "-d", "chub", "-tAc", query]);
  return output.split("\n").filter((line) => line.length > 0);
}

/** Polls `read` until `isDone` holds, failing with what it waited for. No fixed sleeps (verification.md §3). */
export async function waitFor<T>(what: string, read: () => T, isDone: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const value = read();
    if (isDone(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out after 30s waiting for ${what}`);
    await delay(250);
  }
}

export const errorLines = (lines: Record<string, unknown>[]) => lines.filter((line) => line.level === "error");
