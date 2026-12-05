import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { type CommandResult, jsonLines, repoRoot } from "./repo-fixture.js";

const core = join(repoRoot, "packages/core");

beforeAll(() => {
  const build = spawnSync(join(repoRoot, "node_modules/.bin/tsc"), ["-b", core], { encoding: "utf8" });
  expect(build.status, build.stdout + build.stderr).toBe(0);
}, 120_000);

/** Runs an ES module script in a child Node process that imports `@chub/core` by its package name. */
function node(script: string): CommandResult {
  const result = spawnSync("node", ["--input-type=module", "-e", script], { cwd: core, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function oneLine(result: CommandResult): Record<string, unknown> {
  expect(result.status, result.stderr).toBe(0);
  const lines = jsonLines(result.stdout);
  expect(lines).toHaveLength(1);
  return lines[0] ?? {};
}

test("M0-12/AC1 a log line carries every required field", () => {
  const result = node(`
    import { createLogger } from "@chub/core";
    const logger = createLogger({ module: "server", feature: "claims" })
      .child({ correlation_id: "01JHTESTCORRELATION0000000", workspace_id: "ws_1" });
    logger.info("claim.granted", { duration_ms: 12 });
  `);
  const line = oneLine(result);

  expect(typeof line.time).toBe("string");
  expect(new Date(line.time as string).toISOString()).toBe(line.time);
  expect(line).toMatchObject({
    level: "info",
    module: "server",
    feature: "claims",
    event: "claim.granted",
    correlation_id: "01JHTESTCORRELATION0000000",
    workspace_id: "ws_1",
    duration_ms: 12,
  });
  expect(result.stdout).not.toContain('"level":"error"');
});

test("M0-12/AC2 secrets in logged objects are redacted", () => {
  const result = node(`
    import { createLogger } from "@chub/core";
    createLogger({ module: "server" }).info("http.request.received", {
      headers: { authorization: "Bearer chub_cli_TESTSECRET123", cookie: "chub_session=TESTSECRET456" },
      body: { client_secret: "TESTSECRET789" },
      query: { code: "TESTSECRETabc" },
    });
  `);
  const line = oneLine(result);

  expect(result.stdout).not.toMatch(/TESTSECRET/);
  expect(line).toMatchObject({
    headers: { authorization: "[redacted]", cookie: "[redacted]" },
    body: { client_secret: "[redacted]" },
    query: { code: "[redacted]" },
  });
});

test("M0-12/AC3 an error logs its code and cause chain", () => {
  const line = oneLine(
    node(`
      import { createLogger, ChubError } from "@chub/core";
      createLogger({ module: "server" })
        .error("db.query.failed", new ChubError("CHUB_E_INTERNAL", { cause: new Error("connection reset") }));
    `),
  );
  const error = line.error as { code: string; stack: string; cause: { message: string }[] };

  expect(line.level).toBe("error");
  expect(line.event).toBe("db.query.failed");
  expect(error.code).toBe("CHUB_E_INTERNAL");
  expect(error.stack).toContain("ChubError");
  expect(error.cause[0]?.message).toBe("connection reset");
});

test("M0-12/AC4 unknown errors become a safe error body", () => {
  const result = node(`
    import { toErrorBody } from "@chub/core";
    console.log(JSON.stringify(toErrorBody(new Error("password=hunter2 in query"), "01JHTESTCORRELATION0000000")));
  `);
  const body = oneLine(result);

  expect(body).toEqual({
    error: {
      code: "CHUB_E_INTERNAL",
      message: "Something went wrong inside chub.",
      hint: "Try again. If it keeps happening, report it with the correlation id.",
      correlation_id: "01JHTESTCORRELATION0000000",
    },
  });
  expect(result.stdout).not.toContain("hunter2");
});

interface EslintFile {
  messages: { ruleId: string | null; line: number }[];
}

test("M0-12/AC5 a silent catch fails the lint", () => {
  const eslint = join(repoRoot, "node_modules/.bin/eslint");
  const fixture = "tests/fixtures/gates/silent-catch/catches.ts";
  const result = spawnSync(eslint, ["--no-ignore", "--format", "json", fixture], { cwd: repoRoot, encoding: "utf8" });
  const files = JSON.parse(result.stdout) as EslintFile[];
  const reported = files.flatMap((file) => file.messages.filter((message) => message.ruleId === "chub/silent-catch"));

  expect(result.status).toBe(1);
  expect(reported.map((message) => message.line)).toEqual([10, 17]);
});

test("M0-12/AC6 the worker logs the same fields with the inherited correlation id", () => {
  const script = [
    "import logging",
    "from chub_graph.shared import json_log",
    "logger = json_log.configure()",
    "logger.info('graph.extract.started')",
    "try:",
    "    try:",
    "        raise OSError('disk gone')",
    "    except OSError as cause:",
    "        raise RuntimeError('extract failed') from cause",
    "except RuntimeError as exc:",
    "    json_log.log_error(logger, 'graph.extract.failed', exc)",
  ].join("\n");
  const result = spawnSync("uv", ["run", "--locked", "--project", "workers/graph", "python", "-c", script], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, CHUB_CORRELATION_ID: "01JHTESTCORRELATION0000000" },
  });
  const lines = jsonLines(result.stderr);

  expect(result.status, result.stderr).toBe(0);
  expect(lines).toHaveLength(2);
  for (const line of lines) {
    expect(line).toMatchObject({ module: "graph-worker", correlation_id: "01JHTESTCORRELATION0000000" });
  }
  expect(lines[1]).toMatchObject({
    level: "error",
    event: "graph.extract.failed",
    error: { code: "CHUB_E_INTERNAL", message: "extract failed", cause: [{ message: "disk gone" }] },
  });
  expect((lines[1]?.error as { cause: unknown[] }).cause).toHaveLength(1);
});

/** Matches a script building its own JSON log line instead of importing `scripts/log.mjs`. */
const OWN_LOG_LINE = /time:\s*new Date\(\)\.toISOString\(\)/;

test("M0-12/AC7 Project Scripts write their JSON log lines through one shared helper", () => {
  const prTitle = spawnSync("node", ["scripts/check-pr-title.mjs", "feat(server): sign in"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const autopilot = spawnSync("node", ["scripts/autopilot.mjs", "enabled", "--value", "true"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, CHUB_CORRELATION_ID: "01JHTESTCORRELATION0000000" },
  });
  const [prTitleLine] = jsonLines(prTitle.stdout);
  const [autopilotLine] = jsonLines(autopilot.stderr);

  expect(prTitle.status, prTitle.stdout + prTitle.stderr).toBe(0);
  expect(new Date(prTitleLine?.time as string).toISOString()).toBe(prTitleLine?.time);
  expect(prTitleLine).toMatchObject({ level: "info", module: "scripts", event: "pr_title.checked", valid: true });
  expect(autopilot.status, autopilot.stderr).toBe(0);
  expect(autopilot.stdout).toBe("");
  expect(autopilotLine).toMatchObject({
    level: "info",
    module: "scripts",
    feature: "autopilot",
    event: "autopilot.enabled",
    correlation_id: "01JHTESTCORRELATION0000000",
  });

  const scripts = join(repoRoot, "scripts");
  const ownLoggers = readdirSync(scripts)
    .filter((file) => file.endsWith(".mjs") && file !== "log.mjs")
    .filter((file) => OWN_LOG_LINE.test(readFileSync(join(scripts, file), "utf8")));
  expect(ownLoggers, 'import { log } from "./log.mjs" instead of building log lines').toEqual([]);
});
