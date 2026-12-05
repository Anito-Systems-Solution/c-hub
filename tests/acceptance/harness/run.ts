// What one `pnpm test:acceptance` run shares across files: the image, the network and the shared Postgres.
// Global setup only plans the run. The first `useChub()` in any worker starts it, so a run whose scenarios never
// need the system (the repo gates) starts nothing (#211). It must not import the vitest runtime: global setup
// imports it too, and runs outside the runner.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { waitFor } from "./wait-for.js";

const repoRoot = resolve(import.meta.dirname, "../../..");

/** One run's names, and the folder its workers use to agree on who starts the system. Nothing exists yet. */
export interface ChubRun {
  id: string;
  network: string;
  postgres: string;
  stateDir: string;
}

/** What a started run gives a test file. */
interface StartedRun {
  image: string;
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

/** Names a new run and makes its state folder. Starts nothing: that waits for the first `useChub()`. */
export function planRun(): ChubRun {
  const id = randomBytes(4).toString("hex");
  const stateDir = mkdtempSync(join(tmpdir(), `chub-acc-${id}-`));
  return { id, network: `chub-acc-${id}`, postgres: `chub-acc-${id}-pg`, stateDir };
}

// In the state folder: `starting/` is the lock (mkdir is atomic across processes), `ready.json` or `failed.txt`
// is the outcome the other workers wait for.
const lockOf = (run: ChubRun) => join(run.stateDir, "starting");
const readyOf = (run: ChubRun) => join(run.stateDir, "ready.json");
const failedOf = (run: ChubRun) => join(run.stateDir, "failed.txt");

/** Whether any worker began starting the run, so teardown knows there is something to remove. */
function wasStarted(run: ChubRun): boolean {
  return existsSync(lockOf(run));
}

function takeStartLock(run: ChubRun): boolean {
  try {
    mkdirSync(lockOf(run));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw new Error(`could not take the start lock in ${run.stateDir}`, { cause: error });
  }
}

async function startRun(run: ChubRun): Promise<StartedRun> {
  try {
    const started = { image: ensureImage() };
    docker(["network", "create", run.network]);
    await startPostgres(run.postgres, run.network);
    const pending = `${readyOf(run)}.tmp`;
    writeFileSync(pending, JSON.stringify(started));
    renameSync(pending, readyOf(run));
    return started;
  } catch (error) {
    writeFileSync(failedOf(run), error instanceof Error ? error.message : String(error));
    throw error;
  }
}

type StartOutcome = { started: StartedRun } | { failure: string } | undefined;

async function startedByAnother(run: ChubRun): Promise<StartedRun> {
  const outcome = await waitFor<StartOutcome>(
    `run ${run.id}'s image, network and Postgres (another test file is starting them)`,
    () => {
      if (existsSync(failedOf(run))) return { failure: readFileSync(failedOf(run), "utf8") };
      if (!existsSync(readyOf(run))) return undefined;
      return { started: JSON.parse(readFileSync(readyOf(run), "utf8")) as StartedRun };
    },
    { timeoutMs: 120_000, until: (value) => value !== undefined },
  );
  if (outcome === undefined || "failure" in outcome) {
    throw new Error(`starting run ${run.id} failed in another test file: ${outcome?.failure ?? "no outcome"}`);
  }
  return outcome.started;
}

/** Starts the run's image, network and Postgres if no test file has yet, or waits for the one that is. */
export function ensureRunStarted(run: ChubRun): Promise<StartedRun> {
  return takeStartLock(run) ? startRun(run) : startedByAnother(run);
}

/** Removes every container on the run's network, then the network and the state folder. */
export function removeRun(run: ChubRun): void {
  if (wasStarted(run)) {
    // Filters on different keys are ANDed, so two lists: the Postgres may exist without the network, or the reverse.
    const containers = new Set(
      [`network=${run.network}`, `name=^${run.postgres}$`]
        .flatMap((filter) => docker(["ps", "-aq", "--filter", filter]).split("\n"))
        .filter(Boolean),
    );
    if (containers.size > 0) docker(["rm", "-f", "-v", ...containers]);
    const networks = docker(["network", "ls", "-q", "--filter", `name=^${run.network}$`]).trim();
    if (networks !== "") docker(["network", "rm", run.network]);
  }
  rmSync(run.stateDir, { recursive: true, force: true });
}
