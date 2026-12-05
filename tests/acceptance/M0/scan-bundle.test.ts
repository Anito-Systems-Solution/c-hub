import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const TEST_SECRETS = JSON.parse(
  readFileSync(join(repoRoot, "tests/acceptance/harness/test-secrets.json"), "utf8"),
) as Record<string, string>;
// Token-shaped strings are built at run time so the repo never holds one that a secret scanner would flag.
const CLI_TOKEN = `chub_cli_${"x1".repeat(16)}`;
const GITHUB_TOKEN = `ghp_${"A9".repeat(18)}`;
const OAUTH_TOKEN = `oauth-${"z7".repeat(20)}`;

function bundle(files: Record<string, string | Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), "chub-bundle-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

function scan(dir: string, flags: string[] = []) {
  const result = spawnSync("node", ["scripts/scan-bundle.mjs", ...flags, dir], {
    cwd: repoRoot,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: OAUTH_TOKEN },
  });
  return { status: result.status, stdout: result.stdout, lines: jsonLines(result.stdout) };
}

const png = (text: string) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, ...strToU8(text)]);

test("scan-bundle redacts text and zip entries", () => {
  const trace = JSON.stringify({ type: "fill", value: TEST_SECRETS.clientSecret, key: TEST_SECRETS.appPrivateKey });
  const dir = bundle({
    "scenario/server.log": `{"msg":"request","authorization":"Bearer ${CLI_TOKEN}"}\nmodel token ${OAUTH_TOKEN}\n`,
    "scenario/trace.zip": zipSync({ "trace.trace": strToU8(trace), "resources/shot.png": png("no secrets here") }),
    "scenario/screenshot.png": png("clean pixels"),
  });

  const first = scan(dir);
  expect(first.status).toBe(0);
  expect(first.lines.find((line) => line.event === "bundle.redacted")).toMatchObject({
    files: { "scenario/server.log": 2, "scenario/trace.zip": 2, "scenario/screenshot.png": 0 },
    total: 4,
  });
  expect(first.stdout).not.toContain(CLI_TOKEN);
  expect(first.stdout).not.toContain(OAUTH_TOKEN);

  const log = readFileSync(join(dir, "scenario/server.log"), "utf8");
  expect(log).toBe(`{"msg":"request","authorization":"Bearer REDACTED"}\nmodel token REDACTED\n`);
  const entries = unzipSync(readFileSync(join(dir, "scenario/trace.zip")));
  expect(JSON.parse(strFromU8(entries["trace.trace"] ?? new Uint8Array()))).toEqual({
    type: "fill",
    value: "REDACTED",
    key: "REDACTED",
  });
  expect(strFromU8(entries["resources/shot.png"] ?? new Uint8Array())).toContain("no secrets here");

  const second = scan(dir);
  expect(second.status).toBe(0);
  expect(second.lines.find((line) => line.event === "bundle.redacted")).toMatchObject({ total: 0 });
});

test("M0-23/AC1 A token right after an escaped newline is redacted (sad path)", () => {
  const tokens = [`ghp_${"B8".repeat(18)}`, `github_pat_${"C7".repeat(18)}`, `sk-ant-${"D6".repeat(18)}`];
  // Raw JSON text: each token follows the two characters `\` and `n`, so a leading \b finds no word boundary.
  const json = `[${tokens.map((token) => `"line\\n${token}"`).join(",")}]\n`;
  const dir = bundle({ "execution.json": json });

  const result = scan(dir);
  expect(result.status).toBe(0);
  expect(result.lines.filter((line) => line.level === "error")).toEqual([]);
  expect(result.lines.find((line) => line.event === "bundle.redacted")).toMatchObject({
    files: { "execution.json": 3 },
    total: 3,
  });
  const redacted = readFileSync(join(dir, "execution.json"), "utf8");
  for (const token of tokens) expect(redacted).not.toContain(token);
  expect(JSON.parse(redacted)).toEqual(["line\nREDACTED", "line\nREDACTED", "line\nREDACTED"]);
});

test("M0-23/AC2 Existing redaction is unchanged: a token shape inside a word is left alone", () => {
  const embedded = `xghp_${"E5".repeat(18)} mask-${"F4".repeat(12)}`;
  const dir = bundle({ "notes.txt": `${embedded}\n` });

  const result = scan(dir);
  expect(result.status).toBe(0);
  expect(result.lines.find((line) => line.event === "bundle.redacted")).toMatchObject({ total: 0 });
  expect(readFileSync(join(dir, "notes.txt"), "utf8")).toBe(`${embedded}\n`);
});

test("scan-bundle refuses an unredactable binary", () => {
  const dir = bundle({ "server.log": `token ${GITHUB_TOKEN}\n`, "screenshot.png": png(`typed ${GITHUB_TOKEN}`) });

  const result = scan(dir);
  expect(result.status).toBe(1);
  expect(result.lines.map((line) => [line.event, line.file])).toEqual([["bundle.unredactable", "screenshot.png"]]);
  expect(result.stdout).not.toContain(GITHUB_TOKEN);
  // Nothing is rewritten when the bundle can't be made safe: the workflow skips the upload instead.
  expect(readFileSync(join(dir, "server.log"), "utf8")).toContain(GITHUB_TOKEN);

  const missing = scan(join(dir, "does-not-exist"));
  expect(missing.status).toBe(0);
  expect(missing.lines[0]).toMatchObject({ event: "bundle.empty" });
});

test("scan-bundle --refuse-secrets leaves code unchanged and refuses a known Secret value", () => {
  // A patch whose tests use token shapes and test secrets must apply unchanged.
  const patch = `+const token = "${GITHUB_TOKEN}";\n+const secret = "${Object.values(TEST_SECRETS)[0] ?? ""}";\n`;
  const clean = bundle({ "commits/0001.patch": patch });
  const checked = scan(clean, ["--refuse-secrets"]);
  expect(checked.status).toBe(0);
  expect(readFileSync(join(clean, "commits/0001.patch"), "utf8")).toBe(patch);
  expect(checked.lines.find((line) => line.event === "bundle.checked")).toBeDefined();

  const leaked = bundle({ "commits/0001.patch": `${patch}+const oauth = "${OAUTH_TOKEN}";\n` });
  const refused = scan(leaked, ["--refuse-secrets"]);
  expect(refused.status).toBe(1);
  expect(refused.lines.find((line) => line.event === "bundle.secret_found")).toMatchObject({
    file: "commits/0001.patch",
    count: 1,
  });
  expect(refused.stdout).not.toContain(OAUTH_TOKEN);
});
