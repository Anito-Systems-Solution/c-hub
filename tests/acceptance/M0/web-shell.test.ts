// M0-07b: the web shell the server serves at `/`, with sign-in and sign-out, driven in a real browser.
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import type { Page, Route } from "playwright";
import { expect, test } from "vitest";
import {
  browser,
  github,
  useChub,
  useGithubProxy,
  waitFor,
  waitForText,
  type Chub,
  type SandboxKind,
} from "../harness/index.js";

type LogLine = Record<string, unknown>;

/** AC4 stops the database, so this file has its own Postgres. */
const system = (): Promise<Chub> => useChub({ ownPostgres: true });

/** chub's own redirect_uri host: `CHUB_PUBLIC_URL` as the harness sets it. */
const publicUrl = "http://localhost:8080";

/** Waits for a server log line matching `match`, then returns every line. */
function logsUntil(chub: Chub, what: string, match: (line: LogLine) => boolean): Promise<LogLine[]> {
  return waitFor(what, () => chub.logs(), { until: (lines) => lines.some(match) });
}

/**
 * Follows the redirect `route`'s request would get (cookies land in the browser's jar), but sends the browser on to
 * `rewrite(location)` with a fresh navigation: Playwright only routes the first request of a redirect chain, so each
 * cross-host hop has to start one.
 */
async function hop(route: Route, rewrite: (location: string) => string): Promise<void> {
  const answer = await route.fetch({ maxRedirects: 0 });
  const location = answer.headers().location;
  if (location === undefined) {
    await route.fulfill({ response: answer });
    return;
  }
  const next = JSON.stringify(rewrite(new URL(location, route.request().url()).toString()));
  await route.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${next})</script>` });
}

/**
 * Sends the sign-in's cross-host hops to where they really are on this machine: chub's redirect to GitHub (as the
 * container sees the proxy) goes to the proxy, and GitHub's redirect back to `CHUB_PUBLIC_URL` goes to the server.
 */
async function routeSignInHops(page: Page, chub: Chub): Promise<void> {
  const proxy = await useGithubProxy();
  const toServer = (url: string) => url.replace(publicUrl, chub.baseUrl);
  await page.route(`${chub.baseUrl}/auth/github/login**`, (route) =>
    hop(route, (url) => url.replace(proxy.containerUrls.web, proxy.webUrl)),
  );
  await page.route(`${proxy.webUrl}/login/oauth/authorize**`, (route) => hop(route, toServer));
  await page.route(`${publicUrl}/**`, (route) =>
    route.fulfill({ status: 302, headers: { location: toServer(route.request().url()) } }),
  );
}

/** Clicks "Sign in with GitHub" and comes back signed in; outside replay the machine user signs into github.com. */
async function signIn(page: Page, chub: Chub): Promise<void> {
  await routeSignInHops(page, chub);
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  if (github.mode() !== "replay") {
    await page.waitForURL(/github\.com/);
    await github.signInAndAuthorise(page);
  }
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}

type Skip = (note: string) => void;

function skipUntilRecorded(skip: Skip, kind: SandboxKind, scenarioId: string): void {
  const path = github.cassettePath({ suite: "auth", kind, scenarioId });
  if (github.mode() === "replay" && !existsSync(path))
    skip(`no cassette at ${path}: dispatch record-fixtures.yml with suite=auth`);
}

/** The machine user's profile as GitHub answered `GET /user` in this scenario's recording. */
async function recordedUser(): Promise<{ login: string; avatar_url: string }> {
  const { interactions } = (await useGithubProxy()).current.cassette;
  const user = interactions.find((interaction) => interaction.request.path === "/user")?.response.body;
  if (user === undefined) throw new Error("the scenario's cassette has no GET /user");
  return user as { login: string; avatar_url: string };
}

const seededLogin = "seeded-person";

/**
 * A browser with a session made straight in the database, signed in without a trip to GitHub: the cookie carries a
 * random id and the table its SHA-256 hash, as M0-07a stores it.
 */
async function signedInBrowser(chub: Chub): Promise<Page> {
  const sessionId = randomBytes(32).toString("base64url");
  const idHash = createHash("sha256").update(sessionId).digest("hex");
  chub.db.execute(
    `insert into people (github_user_id, login, avatar_url) values (424242, '${seededLogin}', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=') on conflict (github_user_id) do nothing`,
  );
  chub.db.execute(
    `insert into sign_in_sessions (id_hash, person_id, created_at, last_seen_at) select '${idHash}', id, now(), now() from people where github_user_id = 424242`,
  );
  const context = await browser();
  await context.addCookies([{ name: "chub_session", value: sessionId, url: chub.baseUrl }]);
  const page = await context.newPage();
  await page.goto(chub.baseUrl);
  await waitForText(page, seededLogin);
  return page;
}

async function signsIn(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-07b-AC1");
  const chub = await system();
  const page = await (await browser()).newPage();
  await page.goto(chub.baseUrl);
  await signIn(page, chub);

  const user = await recordedUser();
  await waitForText(page, user.login);
  expect(await page.getByRole("img", { name: user.login }).getAttribute("src")).toBe(user.avatar_url);
  expect(new URL(page.url()).pathname).toBe("/");
  const lines = await logsUntil(
    chub,
    "GET /v1/me answered 200",
    (line) => line.event === "http.request.completed" && line.path === "/v1/me" && line.status === 200,
  );
  expect(lines.map((line) => line.event)).toContain("auth.signed_in");
  expect(lines.filter((line) => line.level === "error")).toEqual([]);
}

async function keepsDeepLinks(kind: SandboxKind, skip: Skip): Promise<void> {
  skipUntilRecorded(skip, kind, "M0-07b-AC3");
  const chub = await system();
  const page = await (await browser()).newPage();
  const opened = await page.goto(`${chub.baseUrl}/some/deep/path`);
  expect(opened?.status()).toBe(200);
  expect(opened?.headers()["content-type"]).toMatch(/text\/html/);
  await signIn(page, chub);
  expect(new URL(page.url()).pathname).toBe("/some/deep/path");
}

github.describeEachSandbox("auth", (sandbox) => {
  test("M0-07b/AC1 A person signs in and sees themselves in the shell", ({ skip }) => signsIn(sandbox.kind, skip));
  test("M0-07b/AC3 Deep links survive sign-in", ({ skip }) => keepsDeepLinks(sandbox.kind, skip));
});

test("M0-07b/AC2 A person signs out", async () => {
  const chub = await system();
  const page = await signedInBrowser(chub);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("link", { name: "Sign in with GitHub" }).waitFor();
  expect(await page.getByText(seededLogin).count()).toBe(0);
  await logsUntil(chub, "auth.signed_out", (line) => line.event === "auth.signed_out");
});

test("M0-07b/AC5 API paths are never swallowed by the web fallback", async () => {
  const chub = await system();
  const response = await chub.request("/v1/no-such-endpoint", { headers: { accept: "text/html" } });
  expect(response.status).toBe(404);
  expect(response.headers.get("content-type")).toMatch(/application\/json/);
  expect(await response.json()).toMatchObject({ error: { code: "CHUB_E_NOT_FOUND" } });
});

// Last in the file: it stops the database for good.
test("M0-07b/AC4 An API failure shows its code and correlation id", async () => {
  const chub = await system();
  const page = await signedInBrowser(chub);
  chub.stopDatabase();
  const [me] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/v1/me"), page.reload()]);
  const id = (await me.headerValue("x-chub-correlation-id")) ?? "";
  const { error } = (await me.json()) as { error: { code: string } };
  expect(id).not.toBe("");
  expect(error.code).toMatch(/^CHUB_E_(DB_UNAVAILABLE|INTERNAL)$/);

  const banner = page.getByRole("alert");
  await banner.waitFor();
  const text = await banner.innerText();
  expect(text).toContain(`[${error.code}]`);
  expect(text).toContain(`Correlation id ${id}`);
  await logsUntil(chub, `the error line for ${id}`, (line) => line.level === "error" && line.correlation_id === id);
});
