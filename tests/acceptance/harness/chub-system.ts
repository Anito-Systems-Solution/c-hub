// The real system for a test file (ADR 0011): the production image, a shared Postgres on a per-run Docker network,
// a fresh database per file and one server container per file.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, inject } from "vitest";
import { linesFor, onFileEnd, onScenarioFailure, recordCorrelationId, repoRoot } from "./failure-bundle.js";
import { docker, ensureRunStarted, startPostgres, type StartedRun } from "./run.js";
import { appEnvironment } from "./github/app-jwt.js";
import { oauthClientEnvironment } from "./github/oauth-authorize.js";
import { githubMode } from "./github/proxy-session.js";
import { useGithubProxy, type ReplayProxy } from "./github/replay-proxy.js";
import { collectLogs, type LogText } from "./secret-leak-check.js";
import { secretEnvironment } from "./test-secrets.js";
import { waitFor } from "./wait-for.js";

function containerOutput(name: string): string {
  const result = spawnSync("docker", ["logs", name], { encoding: "utf8", maxBuffer: 64 << 20 });
  return result.stdout + result.stderr;
}

function psql(container: string, database: string, sql: string): string {
  return docker(["exec", container, "psql", "-U", "chub", "-d", database, "-v", "ON_ERROR_STOP=1", "-tAc", sql]);
}

/** A file's own database, queried with psql inside the Postgres container. */
export interface ChubDatabase {
  readonly name: string;
  /** Runs a SELECT and returns its rows. */
  query<Row = Record<string, unknown>>(sql: string): Row[];
  /** Runs statements that return nothing useful (DDL, INSERT). */
  execute(sql: string): void;
}

function databaseOf(container: string, name: string): ChubDatabase {
  return {
    name,
    query: <Row>(sql: string) =>
      JSON.parse(psql(container, name, `select coalesce(json_agg(q), '[]'::json) from (${sql}) q`)) as Row[],
    execute: (sql) => {
      psql(container, name, sql);
    },
  };
}

function dumpTables(db: ChubDatabase, dir: string): void {
  const tables = db.query<{ name: string }>(
    "select table_schema || '.' || table_name as name from information_schema.tables " +
      "where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')",
  );
  for (const { name } of tables) {
    const [schema = "", table = ""] = name.split(".");
    const rows = db.query(`select * from "${schema}"."${table}"`);
    if (rows.length === 0) continue;
    mkdirSync(join(dir, "db"), { recursive: true });
    writeFileSync(join(dir, "db", `${schema === "public" ? table : name}.json`), `${JSON.stringify(rows, null, 2)}\n`);
  }
}

export interface ChubOptions {
  /** Give this file its own Postgres container, so a scenario can stop it (`stopDatabase`). */
  ownPostgres?: boolean;
  /** Server environment variables that replace the harness defaults, such as `CHUB_LOG_LEVEL`. */
  env?: Readonly<Record<string, string>>;
}

/** The running system for one test file. */
export interface Chub {
  /** The server's URL on this machine. It can change after `restart` or `replaceImage`. */
  readonly baseUrl: string;
  readonly db: ChubDatabase;
  /** The image the server runs. */
  readonly image: string;
  /** Fetches `path` from the server with a fresh correlation id, recorded for the failure bundle. */
  request(path: string, init?: RequestInit): Promise<Response>;
  /** The current server container's JSON log lines. */
  logs(): Record<string, unknown>[];
  /** Restarts the server container and waits for `/healthz`. */
  restart(): Promise<void>;
  /** Replaces the server container with one running `image` on the same database. */
  replaceImage(image: string): Promise<void>;
  /** Replaces the server container with one on the same image and database, with `env` as its only overrides. */
  reconfigure(env: Readonly<Record<string, string>>): Promise<void>;
  /** Stops this file's own Postgres (needs `ownPostgres`). */
  stopDatabase(): void;
  stop(): void;
}

function slugOfFile(): string {
  const path = relative(repoRoot, expect.getState().testPath ?? "unknown");
  const [folder = "", file = ""] = path
    .replace(/\.test\.ts$/, "")
    .split("/")
    .slice(-2);
  return `${folder}_${file}`
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .slice(0, 50);
}

function jsonLines(text: string): Record<string, unknown>[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** The Postgres container a file's database lives in, and whether the file owns it. */
interface PostgresHandle {
  container: string;
  isOwn: boolean;
}

class ChubSystem implements Chub {
  baseUrl = "";
  image: string;
  readonly db: ChubDatabase;
  private readonly retiredLogs: LogText[] = [];
  private readonly container: string;
  private readonly postgres: PostgresHandle;
  private envOverrides: Readonly<Record<string, string>>;
  private readonly github: ReplayProxy;

  constructor(
    private readonly run: StartedRun,
    slug: string,
    options: { postgres: PostgresHandle; env: Readonly<Record<string, string>>; github: ReplayProxy },
  ) {
    this.postgres = options.postgres;
    this.envOverrides = options.env;
    this.github = options.github;
    this.image = run.image;
    this.container = `chub-acc-${run.id}-${slug.replaceAll("_", "-")}`;
    this.db = databaseOf(this.postgres.container, `acc_${slug}`);
  }

  createDatabase(): void {
    const admin = databaseOf(this.postgres.container, "chub");
    admin.execute(`drop database if exists ${this.db.name} with (force)`);
    admin.execute(`create database ${this.db.name}`);
  }

  async start(): Promise<void> {
    const env = {
      DATABASE_URL: `postgres://chub:chub@${this.postgres.container}:5432/${this.db.name}`,
      CHUB_PUBLIC_URL: "http://localhost:8080",
      CHUB_PORT: "8080",
      CHUB_LOG_LEVEL: "info",
      // GitHub is the file's replay proxy on the host (M0-14), never github.com itself.
      CHUB_GITHUB_API_URL: this.github.containerUrls.api,
      CHUB_GITHUB_WEB_URL: this.github.containerUrls.web,
      ...secretEnvironment(),
      ...oauthClientEnvironment(githubMode()),
      ...appEnvironment(githubMode()),
      ...this.envOverrides,
    };
    const envArgs = Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
    // host-gateway makes host.docker.internal work on Linux too; Docker Desktop has it already.
    const network = ["--network", this.run.network, "--add-host=host.docker.internal:host-gateway"];
    docker(["run", "-d", "--name", this.container, ...network, "-p", "127.0.0.1::8080"].concat(envArgs, [this.image]));
    await this.waitForHealthz();
  }

  private async waitForHealthz(): Promise<void> {
    this.baseUrl = `http://${docker(["port", this.container, "8080/tcp"]).split("\n")[0] ?? ""}`;
    await waitFor(`${this.container} to answer /healthz`, async () => {
      const state = docker(["inspect", "-f", "{{.State.Status}}", this.container]).trim();
      if (state !== "running")
        throw new Error(`container is ${state}: ${containerOutput(this.container).slice(-2000)}`);
      return (await fetch(`${this.baseUrl}/healthz`, { headers: { connection: "close" } })).status === 200;
    });
  }

  request(path: string, init: RequestInit = {}): Promise<Response> {
    const id = `acc-${randomUUID()}`;
    recordCorrelationId(id);
    const headers = new Headers(init.headers);
    headers.set("x-chub-correlation-id", id);
    // No keep-alive: a pooled socket would outlive a server container restarted between scenarios.
    headers.set("connection", "close");
    return fetch(new URL(path, this.baseUrl), { ...init, headers });
  }

  logs(): Record<string, unknown>[] {
    return jsonLines(containerOutput(this.container));
  }

  allLogs(): LogText[] {
    return [
      ...this.retiredLogs,
      { source: `server container ${this.container}`, text: containerOutput(this.container) },
    ];
  }

  async restart(): Promise<void> {
    docker(["restart", this.container]);
    await this.waitForHealthz();
  }

  async replaceImage(image: string): Promise<void> {
    this.retire();
    this.image = image;
    await this.start();
  }

  async reconfigure(env: Readonly<Record<string, string>>): Promise<void> {
    this.retire();
    this.envOverrides = env;
    await this.start();
  }

  stopDatabase(): void {
    if (!this.postgres.isOwn) throw new Error("stopDatabase needs useChub({ ownPostgres: true })");
    docker(["stop", this.postgres.container]);
  }

  private retire(): void {
    this.retiredLogs.push({
      source: `server container ${this.container} (${this.image})`,
      text: containerOutput(this.container),
    });
    docker(["rm", "-f", this.container]);
  }

  stop(): void {
    this.retire();
    if (this.postgres.isOwn) docker(["rm", "-f", "-v", this.postgres.container]);
    else databaseOf(this.postgres.container, "chub").execute(`drop database if exists ${this.db.name} with (force)`);
  }
}

async function startChub(options: ChubOptions): Promise<Chub> {
  const run = await ensureRunStarted(inject("chubRun"));
  const slug = slugOfFile();
  const postgres = { container: run.postgres, isOwn: options.ownPostgres === true };
  if (postgres.isOwn) {
    postgres.container = `chub-acc-${run.id}-${slug.replaceAll("_", "-")}-pg`;
    await startPostgres(postgres.container, run.network);
  }
  const chub = new ChubSystem(run, slug, { postgres, env: options.env ?? {}, github: await useGithubProxy() });
  onFileEnd(() => {
    chub.stop();
  });
  collectLogs(() => chub.allLogs());
  onScenarioFailure((dir, ids) => {
    const lines = chub.allLogs().flatMap(({ text }) => linesFor(text, ids));
    writeFileSync(join(dir, "server.log.jsonl"), lines.map((line) => `${line}\n`).join(""));
    dumpTables(chub.db, dir);
  });
  chub.createDatabase();
  await chub.start();
  return chub;
}

let current: Promise<Chub> | undefined;

/**
 * The real system for this test file, started on first use: a fresh database `acc_<file>` and one server
 * container from the branch's image, healthy on `/healthz`. Later calls in the same file return the same system.
 */
export function useChub(options: ChubOptions = {}): Promise<Chub> {
  current ??= startChub(options);
  return current;
}
