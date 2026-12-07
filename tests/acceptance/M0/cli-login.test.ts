// M0-09b: the `chub` CLI as a user installs it (the packed tarball): login through the browser, status, logout.
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  browser,
  github,
  installCli,
  isolatedHome,
  useChub,
  waitFor,
  waitForText,
  type Chub,
  type InstalledCli,
  type SandboxKind,
} from "../harness/index.js";

type LogLine = Record<string, unknown>;
type Skip = (note: string) => void;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const machineUser = process.env.BOT_GITHUB_LOGIN ?? "machine-user";
const sandboxRemote = "git@github.com:sandbox-owner/sandbox-repo.git";

/** The machine user, signed in straight in the database (Given state): the session cookie's value. */
function signedInPerson(chub: Chub, login: string, githubUserId: number): string {
  const sessionId = randomBytes(32).toString("base64url");
  const idHash = createHash("sha256").update(sessionId).digest("hex");
  const id = String(githubUserId);
  chub.db.execute(
    `insert into people (github_user_id, login, avatar_url) values (${id}, '${login}', '') on conflict do nothing;` +
      `insert into sign_in_sessions (id_hash, person_id, created_at, last_seen_at) ` +
      `select '${idHash}', id, now(), now() from people where github_user_id = ${id}`,
  );
  return sessionId;
}

function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "cli", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=cli`);
}

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs `chub <args>` in `cwd` with the installed CLI's isolated HOME. */
function chub(cli: InstalledCli, args: string[], cwd = cli.home): Ran {
  const result = spawnSync(cli.chub, args, {
    cwd,
    env: { ...process.env, HOME: cli.home, CHUB_HOME: join(cli.home, ".chub") },
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function cliLog(cli: InstalledCli): LogLine[] {
  const folder = join(cli.home, ".chub", "logs");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((name) =>
    readFileSync(join(folder, name), "utf8")
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line) as LogLine),
  );
}

/** A local clone whose `origin` is the sandbox repo. */
function repoWithOrigin(url: string): string {
  const repo = mkdtempSync(join(tmpdir(), "chub-repo-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["remote", "add", "origin", url], { cwd: repo });
  return repo;
}

/** `chub login`, approved in a browser signed in as the machine user. Resolves with the finished process. */
async function login(cli: InstalledCli, chubSystem: Chub, sessionId: string): Promise<Ran> {
  const child: ChildProcess = spawn(cli.chub, ["login", "--server", chubSystem.baseUrl], {
    env: { ...process.env, HOME: cli.home, CHUB_HOME: join(cli.home, ".chub") },
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const finished = new Promise<number | null>((resolve) => child.on("close", resolve));

  const [, opened] = await waitFor("the login code", () => /^Open (\S+)$/m.exec(stdout), {
    until: (match) => match !== null,
  }).then((match) => match ?? []);
  const page = await (await browser()).newPage();
  await page.context().addCookies([{ name: "chub_session", value: sessionId, url: chubSystem.baseUrl }]);
  // The server's public URL is what the container knows; the browser reaches it at the harness's baseUrl.
  const url = new URL(opened ?? "");
  await page.goto(new URL(`${url.pathname}${url.search}`, chubSystem.baseUrl).href);
  await page.getByRole("button", { name: "Approve" }).click();
  await waitForText(page, "Approved.");
  await page.close();
  const status = await finished;
  return { status, stdout, stderr };
}

/** The one token `chub login` left in the 0600 credentials file. */
function storedToken(cli: InstalledCli): { path: string; token: string } {
  const path = join(cli.home, ".chub", "credentials.json");
  expect(statSync(path).mode & 0o777).toBe(0o600);
  const [token = ""] = Object.values(JSON.parse(readFileSync(path, "utf8")) as Record<string, string>);
  expect(token).toMatch(/^chub_cli_/);
  return { path, token };
}

/** AC1's Then: the log lines, the shared correlation id and no secret anywhere. */
async function expectLoginLogged(cli: InstalledCli, system: Chub, token: string): Promise<void> {
  const lines = cliLog(cli);
  const events = lines.map((line) => line.event);
  expect(events.filter((event) => event === "auth.keychain_unavailable")).toHaveLength(1);
  expect(lines.find((line) => line.event === "auth.keychain_unavailable")).toMatchObject({ level: "warn" });
  expect(events).toContain("cli.login.code_shown");
  const completed = lines.find((line) => line.event === "cli.login.completed");
  expect(completed).toBeDefined();
  // The server's line carries the CLI's correlation id (the file's server also logs the other sandbox's login).
  const serverLines = await waitFor("device.token_issued", () => system.logs(), {
    until: (found) =>
      found.some((line) => line.event === "device.token_issued" && line.correlation_id === completed?.correlation_id),
  });
  expect(JSON.stringify(lines)).not.toContain(token);
  expect(JSON.stringify(serverLines)).not.toContain(token);
  expect([...lines, ...serverLines].filter((line) => line.level === "error")).toEqual([]);
}

/** AC2: inside a repo whose origin is the sandbox repo, status names the Workspace and Project. */
async function expectStatusResolves(cli: InstalledCli, system: Chub, repo: string): Promise<void> {
  const status = chub(cli, ["status"], repo);
  expect(status.status).toBe(0);
  for (const shown of [system.baseUrl, machineUser, "Workspace: sandbox-owner", "file"])
    expect(status.stdout).toContain(shown);
  expect(status.stdout).toContain("Project: github.com/sandbox-owner/sandbox-repo");
  const statusId = cliLog(cli).find((line) => line.event === "cli.status.resolved")?.correlation_id;
  await waitFor("project.resolved", () => system.logs(), {
    until: (found) => found.some((line) => line.event === "project.resolved" && line.correlation_id === statusId),
  });
}

github.describeEachSandbox("cli", (sandbox) => {
  test("M0-09b/AC1, AC2, AC5 chub login, status and logout", async ({ skip }) => {
    skipUntilRecorded(skip, sandbox.kind, "M0-09b-AC1");
    const system = await useChub();
    const cli = installCli();

    const done = await login(cli, system, signedInPerson(system, machineUser, 1));
    expect(done).toMatchObject({ status: 0, stderr: "" });
    expect(done.stdout).toContain(`Signed in to ${system.baseUrl} as ${machineUser}`);
    const { path, token } = storedToken(cli);
    await expectLoginLogged(cli, system, token);

    const repo = repoWithOrigin(sandboxRemote);
    await expectStatusResolves(cli, system, repo);

    // AC5: logging out removes the token, and status says so.
    expect(chub(cli, ["logout"], repo).status).toBe(0);
    expect(existsSync(path)).toBe(false);
    const after = chub(cli, ["status"], repo);
    expect(after.status).toBe(1);
    expect(after.stderr).toContain("[CHUB_E_NOT_LOGGED_IN]");
  });
});

test("M0-09b/AC3 Not signed in gives a clear error", () => {
  const cli = installCli();
  const repo = repoWithOrigin(sandboxRemote);
  const result = chub(cli, ["status"], repo);
  expect(result.status).toBe(1);
  const [message = "", footer = ""] = result.stderr.split("\n");
  expect(message).toBe("✖ You're not signed in. Run `chub login --server <url>`.   [CHUB_E_NOT_LOGGED_IN]");
  expect(footer).toMatch(/^ {2}Correlation id [0-9A-Z]{26} · details in .*\.chub\/logs\/\d{4}-\d{2}-\d{2}\.jsonl$/);
  const failed = cliLog(cli).find((line) => line.event === "cli.command.completed");
  expect(failed).toMatchObject({ error_code: "CHUB_E_NOT_LOGGED_IN" });
});

test("M0-09b/AC6 The packed tarball is self-contained", () => {
  const packed = mkdtempSync(join(tmpdir(), "chub-ac6-"));
  execFileSync("pnpm", ["--filter", "c-hub", "pack", "--pack-destination", packed], { cwd: repoRoot });
  const tarball = join(packed, readdirSync(packed).find((name) => name.endsWith(".tgz")) ?? "missing.tgz");
  const files = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).split("\n");
  const manifest = JSON.parse(
    execFileSync("tar", ["-xzOf", tarball, "package/package.json"], { encoding: "utf8" }),
  ) as { bin: { chub: string }; dependencies: Record<string, string>; optionalDependencies?: Record<string, string> };
  const dependencies = { ...manifest.dependencies, ...manifest.optionalDependencies };
  for (const [name, range] of Object.entries(dependencies)) {
    expect(name.startsWith("@chub/")).toBe(false);
    expect(range.startsWith("workspace:")).toBe(false);
  }
  const bin = `package/${manifest.bin.chub.replace(/^\.\//, "")}`;
  expect(files).toContain(bin);
  expect(execFileSync("tar", ["-xzOf", tarball, bin], { encoding: "utf8" }).startsWith("#!/usr/bin/env node\n")).toBe(
    true,
  );

  const cli = installCli();
  const rootVersion = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version;
  expect(chub(cli, ["--version"]).stdout.trim()).toBe(rootVersion);
});

// Last: it stops the server for this file.
test("M0-09b/AC4 An unreachable server gives a clear error", async () => {
  const system = await useChub();
  const home = isolatedHome();
  const cli: InstalledCli = { ...installCli(), home };
  // Given state: a signed-in CLI (config and credentials as `chub login` leaves them).
  mkdirSync(join(home, ".chub"), { recursive: true });
  writeFileSync(join(home, ".chub", "config.json"), JSON.stringify({ server: system.baseUrl }));
  writeFileSync(join(home, ".chub", "credentials.json"), JSON.stringify({ [system.baseUrl]: "chub_cli_stale" }), {
    mode: 0o600,
  });
  system.stop();
  const started = Date.now();
  const result = chub(cli, ["status"]);
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("[CHUB_E_SERVER_UNREACHABLE]");
  expect(result.stderr).toContain(system.baseUrl);
  expect(result.stderr).toMatch(/Correlation id [0-9A-Z]{26}/);
});
