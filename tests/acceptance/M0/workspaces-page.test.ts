// M0-08b: a Person sees only the Workspaces and Projects whose repos they can read on GitHub, from recorded exchanges.
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { browser, github, useChub, waitFor, waitForText, type Chub, type SandboxKind } from "../harness/index.js";

type LogLine = Record<string, unknown>;
type Skip = (note: string) => void;

/**
 * AC1, AC2, AC3 and AC5 replay cassettes recorded with `scripts/record-fixtures.sh access` in Actions. Until a
 * recording exists, replay can't run them, so they say so and skip rather than pass on a hand-written stand-in.
 */
function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "access", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=access`);
}

const sql = (text: string) => text.replaceAll("'", "''");

/** A Person and a session made straight in the database (Given state); returns the cookie's value. */
function seedPerson(chub: Chub, login: string, githubUserId: number): string {
  const sessionId = randomBytes(32).toString("base64url");
  const idHash = createHash("sha256").update(sessionId).digest("hex");
  chub.db.execute(
    `insert into people (github_user_id, login, avatar_url) values (${String(githubUserId)}, '${sql(login)}', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=') on conflict (github_user_id) do nothing`,
  );
  chub.db.execute(
    `insert into sign_in_sessions (id_hash, person_id, created_at, last_seen_at) select '${idHash}', id, now(), now() from people where github_user_id = ${String(githubUserId)}`,
  );
  return sessionId;
}

const emptyTables = (chub: Chub) => {
  chub.db.execute(
    "delete from repo_access_cache; delete from projects; delete from workspaces; delete from webhook_deliveries",
  );
};

const call = (chub: Chub, path: string, sessionId?: string) =>
  fetch(new URL(path, chub.baseUrl), {
    headers: { ...(sessionId === undefined ? {} : { cookie: `chub_session=${sessionId}` }), connection: "close" },
  });

const checks = (lines: LogLine[]) => lines.filter((line) => line.event === "access.checked");
const waitForLog = (chub: Chub, event: string) =>
  waitFor(event, () => chub.logs(), { until: (lines) => lines.some((line) => line.event === event) });

test("M0-08b/AC1 A Person sees the Workspaces whose repos they can read", async ({ skip }) => {
  skipUntilRecorded(skip, github.sandboxes[0] ?? "org", "M0-08b-AC1");
  skip("AC1 needs the access cassettes: dispatch record-fixtures.yml with suite=access");
  const chub = await useChub();
  emptyTables(chub);
  const sessionId = seedPerson(chub, "machine-user", 1);
  const page = await (await browser()).newPage();
  await page.context().addCookies([{ name: "chub_session", value: sessionId, url: chub.baseUrl }]);
  await page.goto(new URL("/workspaces", chub.baseUrl).href);
  await waitForText(page, "github.com/sandbox-owner/sandbox-repo");
  const lines = await waitForLog(chub, "access.checked");
  expect(checks(lines)[0]).toMatchObject({ result: "write", cached: false });
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
});

test("M0-08b/AC2 A second check within 5 minutes is served from the cache", async ({ skip }) => {
  skip("AC2 needs AC1's access cassette: dispatch record-fixtures.yml with suite=access");
  const chub = await useChub();
  const sessionId = seedPerson(chub, "machine-user", 1);
  await call(chub, "/v1/workspaces", sessionId);
  expect(checks(chub.logs()).at(-1)).toMatchObject({ cached: true });
});

test("M0-08b/AC3 A Person without access sees nothing and can't probe", async ({ skip }) => {
  skip("AC3 needs its access cassette: dispatch record-fixtures.yml with suite=access");
  const chub = await useChub();
  const sessionId = seedPerson(chub, "octocat", 583_231);
  const listed = await call(chub, "/v1/workspaces", sessionId);
  expect(await listed.json()).toEqual([]);
  const [project] = chub.db.query<{ id: string }>("select id from projects limit 1");
  const hidden = await call(chub, `/v1/projects/${project?.id ?? ""}`, sessionId);
  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toMatchObject({ error: { code: "CHUB_E_NOT_FOUND" } });
  expect(checks(chub.logs())[0]).toMatchObject({ result: "none" });
});

test("M0-08b/AC4 GitHub being down denies access with a clear error", async () => {
  const chub = await useChub();
  emptyTables(chub);
  const sessionId = seedPerson(chub, "someone", 77_001);
  chub.db.execute(
    "insert into workspaces (github_account_id, github_login, account_type, installation_id, status) values (900001, 'down-team', 'Organization', 900001, 'active')",
  );
  chub.db.execute(
    "insert into projects (workspace_id, github_repo_id, remote, default_branch, is_private, status) select id, 900001, 'github.com/down-team/private', 'main', true, 'active' from workspaces where github_login = 'down-team'",
  );
  // Nothing listens on port 1 inside the server's container: a real connection failure.
  await chub.reconfigure({ CHUB_GITHUB_API_URL: "http://127.0.0.1:1" });
  const response = await call(chub, "/v1/workspaces", sessionId);
  expect(response.status).toBe(502);
  const id = response.headers.get("x-chub-correlation-id");
  expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_GITHUB_UNAVAILABLE", correlation_id: id } });
  const lines = await waitForLog(chub, "access.github_failed");
  expect(lines.find((line) => line.event === "access.github_failed")).toMatchObject({
    error: { code: "CHUB_E_GITHUB_UNAVAILABLE" },
  });
});

test("M0-08b/AC5 The empty state links to the App installation", async ({ skip }) => {
  skip("AC5 needs GET /app's access cassette: dispatch record-fixtures.yml with suite=access");
  const chub = await useChub();
  emptyTables(chub);
  const sessionId = seedPerson(chub, "someone", 77_002);
  const page = await (await browser()).newPage();
  await page.context().addCookies([{ name: "chub_session", value: sessionId, url: chub.baseUrl }]);
  await page.goto(new URL("/workspaces", chub.baseUrl).href);
  await waitForText(page, "No Workspaces yet. Install the chub GitHub App on your account or org");
  expect(await page.getByRole("link", { name: /Install/ }).getAttribute("href")).toMatch(
    /^https:\/\/github\.com\/apps\/.+\/installations\/new$/,
  );
});
