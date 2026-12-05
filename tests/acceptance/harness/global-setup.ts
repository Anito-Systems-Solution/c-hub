// Once per `pnpm test:acceptance` run (and once per shard): the image, the network and the shared Postgres.
// It must not import the vitest runtime (or anything that registers hooks): global setup runs outside the runner.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import type { TestProject } from "vitest/node";
import { waitFor } from "./wait-for.js";

const repoRoot = resolve(import.meta.dirname, "../../..");

/** What one `pnpm test:acceptance` run shares across files: the image, the network and the Postgres container. */
export interface ChubRun {
  id: string;
  image: string;
  network: string;
  postgres: string;
}

declare module "vitest" {
  interface ProvidedContext {
    chubRun: ChubRun;
  }
}

// The same pinned pgvector image as compose.yaml (verification.md §3: images pinned by digest).
const postgresImage = "pgvector/pgvector:pg16@sha256:484e838076e04939d27d3e176e91c86eea96236126023be8d3059761122e579f";

export function docker(args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
}

/** Runs a container to completion and returns its exit code and combined output. */
export function dockerRun(args: string[]): { status: number | null; output: string } {
  const result = spawnSync("docker", ["run", "--rm", ...args], { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

/** Builds `chub:acceptance` from the working tree with BuildKit, unless CI handed over `CHUB_IMAGE`. */
function ensureImage(): string {
  if (process.env.CHUB_IMAGE) return process.env.CHUB_IMAGE;
  const image = "chub:acceptance";
  const build = spawnSync("docker", ["build", "-q", "-t", image, repoRoot], {
    encoding: "utf8",
    env: { ...process.env, DOCKER_BUILDKIT: "1" },
    maxBuffer: 64 << 20,
  });
  if (build.status !== 0) throw new Error(`docker build of ${image} failed:\n${build.stderr.slice(-4000)}`);
  return image;
}

export async function startPostgres(name: string, network: string): Promise<void> {
  const env = ["-e", "POSTGRES_USER=chub", "-e", "POSTGRES_PASSWORD=chub", "-e", "POSTGRES_DB=chub"];
  // Over TCP, so the init-time server (socket only) doesn't count as ready.
  const health = ["--health-cmd", "pg_isready -h 127.0.0.1 -U chub -d chub", "--health-interval", "1s"];
  docker(["run", "-d", "--name", name, "--network", network, ...env, ...health, postgresImage]);
  await waitFor(`Postgres container ${name} to be healthy`, () =>
    docker(["inspect", "-f", "{{.State.Health.Status}}", name]).trim() === "healthy" ? true : false,
  );
}

/** Creates the run's network and Postgres and ensures the image. Called once per run by the global setup. */
export async function createRun(): Promise<ChubRun> {
  const id = randomBytes(4).toString("hex");
  const run = { id, image: ensureImage(), network: `chub-acc-${id}`, postgres: `chub-acc-${id}-pg` };
  docker(["network", "create", run.network]);
  await startPostgres(run.postgres, run.network);
  return run;
}

/** Removes every container on the run's network, then the network. */
export function removeRun(run: ChubRun): void {
  const containers = docker(["ps", "-aq", "--filter", `network=${run.network}`])
    .split("\n")
    .filter(Boolean);
  if (containers.length > 0) docker(["rm", "-f", "-v", ...containers]);
  docker(["network", "rm", run.network]);
}

/** Set by the harness's own self-tests, so a child Vitest run reuses its parent's system instead of making one. */
export const inheritedRunVariable = "CHUB_ACCEPTANCE_RUN";

export default async function setup(project: TestProject): Promise<() => void> {
  const inherited = process.env[inheritedRunVariable];
  if (inherited !== undefined) {
    project.provide("chubRun", JSON.parse(inherited) as ChubRun);
    return () => undefined;
  }
  const run = await createRun();
  project.provide("chubRun", run);
  return () => {
    removeRun(run);
  };
}
