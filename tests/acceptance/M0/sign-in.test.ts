// M0-07a: a person signs into chub with GitHub, through the App's user OAuth web flow replayed by the proxy.
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { github, useChub, useGithubProxy, waitFor, type Chub, type SandboxKind } from "../harness/index.js";

type LogLine = Record<string, unknown>;
const errorLines = (lines: LogLine[]) => lines.filter((line) => line.level === "error");
const withId = (lines: LogLine[], id: string) => lines.filter((line) => line.correlation_id === id);

/** One person's browser: a cookie jar, one correlation id for the whole sign-in, and redirects followed by hand. */
class Client {
  readonly correlationId = `acc-${randomUUID()}`;
  readonly cookies = new Map<string, string>();
  readonly setCookies: string[] = [];

  constructor(private readonly chub: Chub) {}

  async call(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("x-chub-correlation-id", this.correlationId);
    headers.set("connection", "close");
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie !== "") headers.set("cookie", cookie);
    const response = await fetch(new URL(path, this.chub.baseUrl), { ...init, headers, redirect: "manual" });
    for (const line of response.headers.getSetCookie()) this.keep(line);
    return response;
  }

  private keep(line: string): void {
    this.setCookies.push(line);
    const [pair = ""] = line.split(";");
    const [name = "", value = ""] = pair.split("=");
    if (/Max-Age=0/i.test(line) || value === "") this.cookies.delete(name);
    else this.cookies.set(name, value);
  }

  /** `/auth/github/login`, GitHub's authorize leg, then chub's callback with GitHub's code and state. */
  async signIn(returnTo = "/projects"): Promise<Response> {
    const login = await this.call(`/auth/github/login?return_to=${encodeURIComponent(returnTo)}`);
    expect(login.status).toBe(302);
    const callback = await github.authorize(login.headers.get("location") ?? "");
    return this.call(`/auth/github/callback${callback.search}`);
  }
}

/** Waits for `event` with this correlation id, then returns every server log line. */
function logsWith(chub: Chub, id: string, event: string): Promise<LogLine[]> {
  return waitFor(`${event} for ${id}`, () => chub.logs(), {
    until: (lines) => withId(lines, id).some((line) => line.event === event),
  });
}

/**
 * The flow scenarios replay cassettes recorded with `scripts/record-fixtures.sh auth` in Actions. Until a recording
 * exists, replay can't run them, so they say so and skip rather than pass on a hand-written stand-in.
 */
type Skip = (note: string) => void;

function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "auth", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=auth`);
}

/** The machine user's profile as GitHub answered `GET /user` in this scenario's recording. */
async function recordedUser(): Promise<{ id: number; login: string }> {
  const { interactions } = (await useGithubProxy()).current.cassette;
  const user = interactions.find((interaction) => interaction.request.path === "/user")?.response.body;
  if (user === undefined) throw new Error("the scenario's cassette has no GET /user");
  return user as { id: number; login: string };
}

async function signsIn(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-07a-AC1");
  const chub = await useChub();
  const client = new Client(chub);
  const callback = await client.signIn("/projects");
  expect(callback.status).toBe(302);
  expect(callback.headers.get("location")).toBe("/projects");
  const sessionCookie = client.setCookies.find((line) => line.startsWith("chub_session="));
  expect(sessionCookie).toMatch(/HttpOnly/i);
  expect(sessionCookie).toMatch(/SameSite=Lax/i);

  const me = await client.call("/v1/me");
  expect(me.status).toBe(200);
  const user = await recordedUser();
  expect(await me.json()).toMatchObject({ login: user.login, github_user_id: user.id });
  if (github.mode() !== "replay") expect(user.login).toBe(process.env.BOT_GITHUB_LOGIN);

  const lines = await logsWith(chub, client.correlationId, "auth.signed_in");
  const events = withId(lines, client.correlationId).map((line) => line.event);
  expect(events).toEqual(expect.arrayContaining(["auth.sign_in.started", "auth.signed_in"]));
  const text = JSON.stringify(lines);
  expect(text).not.toContain(client.cookies.get("chub_session"));
  expect(text).not.toContain(new URL(callback.url).searchParams.get("code") ?? "no code");
  expect(errorLines(lines)).toEqual([]);
}

async function refusesForgedState(): Promise<void> {
  const chub = await useChub();
  const client = new Client(chub);
  const login = await client.call("/auth/github/login?return_to=/projects");
  expect(client.cookies.get("chub_oauth_state")).toMatch(/^[\w-]{43}$/);
  expect(login.headers.get("location")).toContain("/login/oauth/authorize?");

  const callback = await client.call("/auth/github/callback?code=some-code&state=forged-state");
  expect(callback.status).toBe(400);
  expect(await callback.json()).toMatchObject({
    error: { code: "CHUB_E_OAUTH_STATE", correlation_id: client.correlationId },
  });
  expect(client.setCookies.some((line) => line.startsWith("chub_session="))).toBe(false);
  const proxyLines = (await useGithubProxy()).logs().filter((line) => line.event !== "session.started");
  expect(proxyLines).toEqual([]);
  const lines = await logsWith(chub, client.correlationId, "auth.sign_in.failed");
  expect(withId(lines, client.correlationId)).toContainEqual(
    expect.objectContaining({ event: "auth.sign_in.failed", error: { code: "CHUB_E_OAUTH_STATE" } }),
  );
}

async function reportsRefusedCode(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-07a-AC3");
  const chub = await useChub();
  // The recording replays a code GitHub already exchanged: the first sign-in uses it, the second is refused.
  const first = new Client(chub);
  const login = await first.call("/auth/github/login?return_to=/");
  const used = await github.authorize(login.headers.get("location") ?? "");
  expect((await first.call(`/auth/github/callback${used.search}`)).status).toBe(302);

  const second = new Client(chub);
  const again = await second.call("/auth/github/login?return_to=/");
  const state = new URL(again.headers.get("location") ?? "").searchParams.get("state") ?? "";
  const code = used.searchParams.get("code") ?? "";
  const callback = await second.call(`/auth/github/callback?code=${code}&state=${state}`);
  expect(callback.status).toBe(502);
  const body = (await callback.json()) as { error: Record<string, string> };
  expect(body.error).toMatchObject({ code: "CHUB_E_GITHUB_UNAVAILABLE", correlation_id: second.correlationId });
  expect(body.error.hint).toMatch(/signing in again/);
  const lines = await logsWith(chub, second.correlationId, "auth.sign_in.failed");
  expect(withId(lines, second.correlationId)).toContainEqual(
    expect.objectContaining({ event: "auth.sign_in.failed", github_error: "bad_verification_code" }),
  );
}

async function signsOut(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-07a-AC4");
  const chub = await useChub();
  const client = new Client(chub);
  expect((await client.signIn()).status).toBe(302);
  const oldSession = client.cookies.get("chub_session") ?? "";

  const logout = await client.call("/auth/logout", { method: "POST" });
  expect(logout.status).toBe(204);
  expect(client.setCookies.at(-1)).toMatch(/^chub_session=;.*Max-Age=0/i);
  const me = await chub.request("/v1/me", { headers: { cookie: `chub_session=${oldSession}` } });
  expect(me.status).toBe(401);
  expect(await me.json()).toMatchObject({ error: { code: "CHUB_E_UNAUTHENTICATED" } });
  await logsWith(chub, client.correlationId, "auth.signed_out");
}

github.describeEachSandbox("auth", (sandbox) => {
  test("M0-07a/AC1 A person signs in with GitHub", ({ skip }) => signsIn(sandbox.kind, skip));
  test("M0-07a/AC2 A forged state is refused", refusesForgedState);
  test("M0-07a/AC3 GitHub refusing the code gives a clear error", ({ skip }) => reportsRefusedCode(sandbox.kind, skip));
  test("M0-07a/AC4 Signing out ends the session", ({ skip }) => signsOut(sandbox.kind, skip));
});

test("M0-07a/AC5 Without a session, /v1/me is refused", async () => {
  const chub = await useChub();
  const noCookie = await chub.request("/v1/me");
  const madeUp = await chub.request("/v1/me", { headers: { cookie: `chub_session=${"x".repeat(43)}` } });
  for (const response of [noCookie, madeUp]) {
    const id = response.headers.get("x-chub-correlation-id") ?? "";
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_UNAUTHENTICATED", correlation_id: id } });
    const lines = await logsWith(chub, id, "http.request.completed");
    expect(withId(lines, id)).toEqual([expect.objectContaining({ event: "http.request.completed", status: 401 })]);
    expect(errorLines(lines)).toEqual([]);
  }
});
