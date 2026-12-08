import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { parse } from "yaml";
import { DeployStack, rootVersion } from "./deploy-stack.js";
import { jsonLines, outputTail, readRepoFile, repoRoot, type CommandResult } from "./repo-fixture.js";

// M0-11: the Dokploy Compose file booted for real, and scripts/deploy-staging.sh on recorded Dokploy responses.

const recorded = (name: string): string => join(repoRoot, "tests/fixtures/recorded/dokploy", name);

const stagingEnv = {
  DOKPLOY_PROJECT_ID: "proj-chub",
  STAGING_DOMAIN: "staging.chub.test",
  GITHUB_REPOSITORY_OWNER: "Anito-Systems-Solution",
  CHUB_STAGING_MASTER_KEY: "master-key-secret-value",
  CHUB_STAGING_POSTGRES_PASSWORD: "postgres-secret-value",
  TEST_APP_ID: "123",
  TEST_APP_PRIVATE_KEY: "-----BEGIN KEY-----\nprivate-key-secret-value\n-----END KEY-----",
  TEST_APP_WEBHOOK_SECRET: "webhook-secret-value",
  TEST_APP_CLIENT_ID: "client-id-value",
  TEST_APP_CLIENT_SECRET: "client-secret-value",
  DOKPLOY_API_TOKEN: "dokploy-token-secret-value",
};

function script(args: string[], env: NodeJS.ProcessEnv = {}): CommandResult {
  const result = spawnSync("bash", ["scripts/deploy-staging.sh", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, ...stagingEnv, ...env },
    maxBuffer: 64 << 20,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The plain lines of a `plan` run: everything that isn't a JSON log line. */
const plainLines = (stdout: string): string[] =>
  stdout.split("\n").filter((line) => line !== "" && !line.startsWith("{"));

/** A recording with its `@repo` compose file replaced by this repo's, so editing the file never stales it. */
function withRepoComposeFile(name: string): string {
  const state = JSON.parse(readFileSync(recorded(name), "utf8")) as { compose_one: { body: { composeFile: string } } };
  state.compose_one.body.composeFile = readRepoFile("compose.dokploy.yaml");
  const file = join(mkdtempSync(join(tmpdir(), "dokploy-")), name);
  writeFileSync(file, JSON.stringify(state));
  return file;
}

test("M0-11/AC2 first deploy creates everything", () => {
  const result = script(["plan", "--version", "0.0.1", "--from", recorded("empty-project.json")]);
  expect(result.status, outputTail(result)).toBe(0);
  expect(plainLines(result.stdout)).toEqual([
    "create compose",
    "update compose file",
    "update env",
    "create domain",
    "deploy",
  ]);
  const planned = jsonLines(result.stdout).find((line) => line["event"] === "deploy.planned");
  const env = planned?.["env"] as Record<string, string>;
  expect(Object.keys(env)).toEqual(
    expect.arrayContaining(["CHUB_VERSION", "CHUB_MASTER_KEY", "POSTGRES_PASSWORD", "DATABASE_URL"]),
  );
  expect(new Set(Object.values(env))).toEqual(new Set(["***"]));
  for (const secret of Object.values(stagingEnv)) expect(result.stdout + result.stderr).not.toContain(secret);
});

test("M0-11/AC3 a later deploy only updates the version", () => {
  const result = script(["plan", "--version", "0.0.2", "--from", withRepoComposeFile("staging-0.0.1.json")]);
  expect(result.status, outputTail(result)).toBe(0);
  expect(plainLines(result.stdout)).toEqual([
    "previous_version: 0.0.1",
    "run snapshot schedule",
    "update env",
    "deploy",
  ]);
});

test("M0-11/AC4 Dokploy refusing the token stops the deploy", () => {
  const result = script(["plan", "--version", "0.0.2", "--from", recorded("refused.json")]);
  expect(result.status).toBe(1);
  expect(jsonLines(result.stdout)).toContainEqual(
    expect.objectContaining({ level: "error", event: "deploy.dokploy_refused", status: "401" }),
  );
  expect(result.stdout + result.stderr).not.toContain(stagingEnv.DOKPLOY_API_TOKEN);
});

test("M0-11/AC8 the Postgres password comes from its own secret, not the master key", () => {
  const result = script(["plan", "--version", "0.0.1", "--from", recorded("empty-project.json")]);
  const planned = jsonLines(result.stdout).find((line) => line["event"] === "deploy.planned");
  const sources = planned?.["sources"] as Record<string, string>;
  expect(sources["POSTGRES_PASSWORD"]).toBe("CHUB_STAGING_POSTGRES_PASSWORD");
  expect(sources["DATABASE_URL"]).toBe("CHUB_STAGING_POSTGRES_PASSWORD");
  expect(sources["CHUB_MASTER_KEY"]).toBe("CHUB_STAGING_MASTER_KEY");
});

interface Workflow {
  concurrency?: { group: string; "cancel-in-progress": boolean };
  on: Record<string, unknown>;
  jobs: Record<
    string,
    { needs?: string | string[]; if?: string; uses?: string; secrets?: string; steps?: Record<string, unknown>[] }
  >;
}
const workflow = (file: string): Workflow => parse(readRepoFile(`.github/workflows/${file}`)) as Workflow;

function expectSecretsOnlyInEnv(deploy: Workflow): void {
  const steps = Object.values(deploy.jobs).flatMap((job) => job.steps ?? []);
  for (const step of steps) {
    const rest = Object.fromEntries(Object.entries(step).filter(([key]) => key !== "env")) as { run?: string };
    expect(JSON.stringify(rest), "a secret outside `env:`").not.toContain("secrets.");
    expect(rest.run ?? "", "an expression inside `run:`").not.toContain("${{");
  }
}

test("M0-11/AC6 the workflows are wired safely", () => {
  const lint = spawnSync(
    "actionlint",
    [".github/workflows/deploy-staging.yml", ".github/workflows/release-please.yml"],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  );
  expect(lint.status, lint.stdout + lint.stderr).toBe(0);

  const release = workflow("release-please.yml").jobs["deploy-staging"];
  expect(release?.needs).toEqual(expect.arrayContaining(["release-please", "publish-image", "publish-npm"]));
  expect(release?.if).toBe("needs.release-please.outputs.release_created == 'true'");
  expect(release?.uses).toBe("./.github/workflows/deploy-staging.yml");

  const deploy = workflow("deploy-staging.yml");
  expect(Object.keys(deploy.on).sort()).toEqual(["workflow_call", "workflow_dispatch"]);
  expect(deploy.concurrency).toEqual({ group: "staging", "cancel-in-progress": false });
  expectSecretsOnlyInEnv(deploy);
  const secretNames = readRepoFile(".github/workflows/deploy-staging.yml").match(/secrets\.(\w+)/g) ?? [];
  expect(secretNames.length).toBeGreaterThanOrEqual(11);
});

const stack = new DeployStack();

beforeAll(() => {
  stack.up();
}, 600_000);

afterAll(() => {
  stack.down();
}, 120_000);

test("M0-11/AC1 the Dokploy Compose file boots chub", () => {
  const health = stack.healthInside();
  expect(health.status).toBe(200);
  expect(health.body).toMatchObject({ version: rootVersion, database: "ok" });
  const logs = stack.serverLogs();
  expect(logs).toContain("server.started");
  expect(logs).toContain("db.migrated");
  expect(logs).not.toContain('"level":"error"');
  const services = stack.services();
  expect(services.map((line) => line.split(" ")[1])).toEqual(["healthy", "healthy"]);
  expect(services.join("\n"), "a published host port").not.toContain("->");
});

test("M0-11/AC5 a deployment that never becomes healthy fails clearly", () => {
  const started = Date.now();
  const result = script(["wait", "--url", stack.healthUrl(), "--version", "0.0.2", "--timeout", "15"]);
  expect(result.status).toBe(1);
  expect(Date.now() - started).toBeGreaterThanOrEqual(14_000);
  expect(jsonLines(result.stdout)).toContainEqual(
    expect.objectContaining({
      event: "deploy.unhealthy",
      expected_version: "0.0.2",
      last_version: rootVersion,
      last_body: expect.stringContaining('"database":"ok"') as unknown,
    }),
  );
}, 60_000);

test("M0-11/AC7 a snapshot restores the database", () => {
  const device = stack.healthUrl().replace("/healthz", "/v1/auth/device");
  const body = '{"machine_name":"snapshot-test"}';
  const created = spawnSync("curl", ["-sS", "-X", "POST", "-H", "content-type: application/json", "-d", body, device]);
  expect(created.status, String(created.stderr)).toBe(0);
  expect(stack.psql("select count(*) from device_authorizations")).toBe("1");

  const snapshot = "predeploy-0.0.1-test.dump";
  stack.runInPostgres(script(["snapshot-command", snapshot]).stdout);
  // A newer image's extra migration, applied after the snapshot.
  stack.psql("create table extra_table (id int)");
  stack.psql("insert into kysely_migration (name, timestamp) values ('9999_extra', now()::text)");

  const restored = script(["restore-snapshot", "--local", snapshot], {
    ...stack.cleanEnv,
    LOCAL_COMPOSE: stack.localCompose,
  });
  expect(restored.status, outputTail(restored)).toBe(0);
  expect(jsonLines(restored.stdout)).toContainEqual(expect.objectContaining({ event: "deploy.snapshot_restored" }));
  expect(stack.psql("select count(*) from device_authorizations")).toBe("1");
  expect(stack.psql("select to_regclass('extra_table') is null")).toBe("t");
  expect(stack.psql("select count(*) from kysely_migration where name = '9999_extra'")).toBe("0");
  const healthy = script(["wait", "--url", stack.healthUrl(), "--version", rootVersion, "--timeout", "60"]);
  expect(healthy.status, outputTail(healthy)).toBe(0);
  expect(stack.serverLogs()).not.toContain('"level":"error"');
}, 120_000);

test("M0-11/AC8 a new master key doesn't break the database connection", () => {
  stack.writeEnv(stack.keyB);
  stack.redeploy();
  const health = stack.healthInside();
  expect(health.status).toBe(200);
  expect(health.body.database).toBe("ok");
}, 120_000);
