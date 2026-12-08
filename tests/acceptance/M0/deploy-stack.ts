import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRepoFile, repoRoot } from "./repo-fixture.js";

/** The Dokploy Compose file (compose.dokploy.yaml) running on the local Docker, as Dokploy would run it (M0-11). */

export const rootVersion = (JSON.parse(readRepoFile("package.json")) as { version: string }).version;

export interface Health {
  status: number;
  body: { version: string; database: string };
}

export class DeployStack {
  readonly owner = "chub-test-owner";
  readonly keyA = Buffer.alloc(32, "a").toString("base64");
  readonly keyB = Buffer.alloc(32, "b").toString("base64");
  private readonly envFile = join(mkdtempSync(join(tmpdir(), "deploy-compose-")), "env");
  private readonly compose = ["compose", "-p", `chubdeploy${String(process.pid)}`, "-f", "compose.dokploy.yaml"];
  private createdNetwork = false;
  /** Compose prefers the shell's variables to the env file's, and CI's shell has its own DATABASE_URL and keys. */
  readonly cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !key.startsWith("CHUB_") && !["DATABASE_URL", "POSTGRES_PASSWORD"].includes(key),
    ),
  );

  /** What the script's `--local` mode runs compose with. */
  get localCompose(): string {
    return `docker ${[...this.compose, "--env-file", this.envFile].join(" ")}`;
  }

  docker(args: string[]): string {
    return execFileSync("docker", args, {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 << 20,
      stdio: ["ignore", "pipe", "pipe"],
      env: this.cleanEnv,
    });
  }

  private composeRun(args: string[]): string {
    return this.docker([...this.compose, "--env-file", this.envFile, ...args]);
  }

  writeEnv(masterKey: string): void {
    const values = {
      CHUB_VERSION: rootVersion,
      CHUB_IMAGE_OWNER: this.owner,
      CHUB_PUBLIC_URL: "https://staging.chub.test",
      CHUB_MASTER_KEY: masterKey,
      POSTGRES_PASSWORD: "stable-postgres-password",
      DATABASE_URL: "postgres://chub:stable-postgres-password@postgres:5432/chub",
      CHUB_GITHUB_APP_ID: "1",
      CHUB_GITHUB_APP_PRIVATE_KEY: "not-a-key",
      CHUB_GITHUB_WEBHOOK_SECRET: "webhook",
      CHUB_GITHUB_CLIENT_ID: "client",
      CHUB_GITHUB_CLIENT_SECRET: "secret",
    };
    writeFileSync(
      this.envFile,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}`)
        .join("\n"),
    );
  }

  /** Tags the acceptance image as the release image and starts both services. */
  up(): void {
    const image = process.env["CHUB_IMAGE"] ?? "chub:acceptance";
    if (process.env["CHUB_IMAGE"] === undefined) this.docker(["build", "-q", "-t", image, "."]);
    this.docker(["tag", image, `ghcr.io/${this.owner}/c-hub:${rootVersion}`]);
    this.createdNetwork = spawnSync("docker", ["network", "create", "dokploy-network"]).status === 0;
    this.writeEnv(this.keyA);
    this.composeRun(["up", "-d", "--wait"]);
  }

  /** Redeploys with the env file as it is now. */
  redeploy(): void {
    this.composeRun(["up", "-d", "--wait"]);
  }

  down(): void {
    spawnSync("docker", [...this.compose, "--env-file", this.envFile, "down", "-v"], {
      cwd: repoRoot,
      env: this.cleanEnv,
    });
    spawnSync("docker", ["rmi", `ghcr.io/${this.owner}/c-hub:${rootVersion}`]);
    if (this.createdNetwork) spawnSync("docker", ["network", "rm", "dokploy-network"]);
  }

  /** `/healthz` from the host, on the server container's address (the file publishes no ports). */
  healthUrl(): string {
    const id = this.composeRun(["ps", "-q", "server"]).trim();
    const format = "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}";
    const ip = this.docker(["inspect", "-f", format, id]).trim().split(" ")[0];
    return `http://${String(ip)}:8080/healthz`;
  }

  /** `/healthz` from inside the `server` container. */
  healthInside(): Health {
    const code =
      "fetch('http://127.0.0.1:8080/healthz').then(async (r) => console.log(JSON.stringify({ status: r.status, body: await r.json() })))";
    return JSON.parse(this.composeRun(["exec", "-T", "server", "node", "-e", code])) as Health;
  }

  psql(sql: string): string {
    return this.composeRun(["exec", "-T", "postgres", "psql", "-U", "chub", "-d", "chub", "-tAc", sql]).trim();
  }

  runInPostgres(command: string): void {
    this.composeRun(["exec", "-T", "postgres", "sh", "-c", command]);
  }

  serverLogs(): string {
    return this.composeRun(["logs", "--no-color", "server"]);
  }

  /** One line per service: name, health, ports. */
  services(): string[] {
    return this.composeRun(["ps", "--format", "{{.Service}} {{.Health}} {{.Ports}}"]).trim().split("\n");
  }
}
