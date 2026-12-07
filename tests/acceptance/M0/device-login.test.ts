// M0-09a: a Person approves `chub login` in the browser (device authorization), and the CLI calls the API with the
// chub CLI token it gets. No GitHub token reaches the machine.
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { browser, github, useChub, waitFor, waitForText, type Chub, type SandboxKind } from "../harness/index.js";

type LogLine = Record<string, unknown>;
type Skip = (note: string) => void;

interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  interval: number;
  expires_in: number;
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

const bearer = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });

/** A signed-in Person straight in the database (Given state): returns the session cookie's value. */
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

async function issueDeviceCode(chub: Chub, machineName = "ana-laptop"): Promise<DeviceCode> {
  const response = await chub.request("/v1/auth/device", json({ machine_name: machineName }));
  expect(response.status).toBe(200);
  return (await response.json()) as DeviceCode;
}

async function poll(chub: Chub, code: DeviceCode): Promise<{ status: number; id: string | null; body: LogLine }> {
  const response = await chub.request("/v1/auth/device/token", json({ device_code: code.device_code }));
  return {
    status: response.status,
    id: response.headers.get("x-chub-correlation-id"),
    body: (await response.json()) as LogLine,
  };
}

const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** The Person opens `verification_uri_complete` signed in, sees the machine and clicks `button`. */
async function decideInBrowser(
  chub: Chub,
  person: { sessionId: string; button: "Approve" | "Deny" },
  code: DeviceCode,
) {
  const { sessionId, button } = person;
  const page = await (await browser()).newPage();
  await page.context().addCookies([{ name: "chub_session", value: sessionId, url: chub.baseUrl }]);
  // The server's public URL is what the container knows; the browser reaches it at the harness's baseUrl.
  const opened = new URL(code.verification_uri_complete);
  await page.goto(new URL(`${opened.pathname}${opened.search}`, chub.baseUrl).href);
  await waitForText(page, "ana-laptop");
  await page.getByRole("button", { name: button }).click();
  await waitForText(page, button === "Approve" ? "Approved." : "Denied.");
  await page.close();
}

/** Polls at the given interval until the answer isn't `authorization_pending`; returns every answer. */
async function pollUntilDecided(chub: Chub, code: DeviceCode) {
  const answers = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const answer = await poll(chub, code);
    answers.push(answer);
    if (answer.body.error !== "authorization_pending") break;
    await sleep(code.interval);
  }
  return answers;
}

/** A device approved in the browser, and the CLI token its first poll gets. */
async function approvedToken(chub: Chub, sessionId: string): Promise<string> {
  const code = await issueDeviceCode(chub);
  await decideInBrowser(chub, { sessionId, button: "Approve" }, code);
  const granted = await poll(chub, code);
  expect(granted.status).toBe(200);
  return String(granted.body.access_token);
}

const waitForLog = (chub: Chub, event: string) =>
  waitFor(event, () => chub.logs(), { until: (lines) => lines.some((line) => line.event === event) });

/** The device login's events are logged, no secret value appears in any line, and nothing is logged as an error. */
async function expectCleanLog(chub: Chub, secrets: string[]): Promise<void> {
  const lines = await waitForLog(chub, "project.resolved");
  const events = lines.map((line) => line.event);
  for (const event of ["device.code_issued", "device.approved", "device.token_issued", "project.resolved"])
    expect(events).toContain(event);
  const text = JSON.stringify(lines);
  for (const secret of secrets) expect(text).not.toContain(secret);
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
}

function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "device", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=device`);
}

github.describeEachSandbox("device", (sandbox) => {
  /**
   * Replays `device/<kind>/M0-09a-AC1.json` (the permission exchange for the private sandbox repo). Until it is
   * recorded, replay can't run it, so it says so and skips rather than pass on a hand-written stand-in.
   */
  test("M0-09a/AC1 A Person approves a device and the token works", async ({ skip }) => {
    skipUntilRecorded(skip, sandbox.kind, "M0-09a-AC1");
    const chub = await useChub();
    const login = process.env.BOT_GITHUB_LOGIN ?? "machine-user";
    const sessionId = signedInPerson(chub, login, 1);
    const code = await issueDeviceCode(chub);
    expect(code).toMatchObject({ interval: 5, expires_in: 900 });
    expect(code.user_code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
    const early = await poll(chub, code);
    expect(early.body.error).toBe("authorization_pending");

    await sleep(code.interval);
    await decideInBrowser(chub, { sessionId, button: "Approve" }, code);
    const answers = await pollUntilDecided(chub, code);
    const granted = answers.at(-1);
    expect(granted?.status).toBe(200);
    const token = String(granted?.body.access_token);
    expect(token).toMatch(/^chub_cli_[\w-]{43}$/);
    expect(granted?.body.person).toMatchObject({ login });

    const remote = encodeURIComponent("git@github.com:sandbox-owner/sandbox-repo.git");
    const resolved = await chub.request(`/v1/projects/resolve?remote=${remote}`, bearer(token));
    expect(resolved.status).toBe(200);
    expect(await resolved.json()).toMatchObject({
      workspace: { github_login: "sandbox-owner" },
      project: { remote: "github.com/sandbox-owner/sandbox-repo" },
    });

    await expectCleanLog(chub, [token, code.device_code, code.user_code, code.user_code.replace("-", "")]);
  });
});

test("M0-09a/AC2 A denied device gets no token", async () => {
  const chub = await useChub();
  const sessionId = signedInPerson(chub, "ana", 90_201);
  const code = await issueDeviceCode(chub);
  await decideInBrowser(chub, { sessionId, button: "Deny" }, code);
  const denied = await poll(chub, code);
  expect(denied.status).toBe(400);
  expect(denied.body).toMatchObject({
    error: "access_denied",
    code: "CHUB_E_DEVICE_CODE_DENIED",
    correlation_id: denied.id,
  });
  await waitForLog(chub, "device.denied");
});

test("M0-09a/AC5 A made-up CLI token is refused", async () => {
  const chub = await useChub();
  const response = await chub.request("/v1/projects/resolve?remote=github.com/a/b", bearer("chub_cli_madeup"));
  const id = response.headers.get("x-chub-correlation-id");
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_UNAUTHENTICATED", correlation_id: id } });
  const lines = await waitForLog(chub, "cli_token.rejected");
  expect(lines.find((line) => line.event === "cli_token.rejected")).toMatchObject({ correlation_id: id });
  expect(JSON.stringify(lines)).not.toContain("chub_cli_madeup");
});

test("M0-09a/AC6 An unknown remote is a clear 404", async () => {
  const chub = await useChub();
  const token = await approvedToken(chub, signedInPerson(chub, "ana", 90_202));
  const me = await chub.request("/v1/me", bearer(token));
  expect(await me.json()).toMatchObject({ login: "ana" });
  // A CLI token can't approve another machine: that needs the browser's session.
  const other = await issueDeviceCode(chub);
  const approval = await chub.request(
    "/v1/auth/device/approve",
    json({ user_code: other.user_code }, { authorization: `Bearer ${token}` }),
  );
  expect(approval.status).toBe(401);

  const remote = encodeURIComponent("https://github.com/someone/elsewhere");
  const response = await chub.request(`/v1/projects/resolve?remote=${remote}`, bearer(token));
  expect(response.status).toBe(404);
  const body = (await response.json()) as { error: Record<string, string> };
  expect(body.error).toMatchObject({ code: "CHUB_E_PROJECT_NOT_FOUND" });
  expect(body.error.hint).toMatch(/Install the chub GitHub App on someone\/elsewhere/);
});
