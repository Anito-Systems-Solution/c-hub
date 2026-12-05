// M0-14: GitHub through the replay proxy, on both sandboxes (ADR 0011, ADR 0023).
import { spawn } from "node:child_process";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, inject, test } from "vitest";
import {
  findLeaks,
  github,
  onlySandbox,
  redactCassette,
  step,
  TEST_SECRETS,
  useGithubProxy,
  type Cassette,
  type ReplayProxy,
} from "../harness/index.js";
import { jsonLines, repoRoot } from "./repo-fixture.js";

const repoPath = "/repos/sandbox-owner/sandbox-repo";
const isReplay = github.mode() === "replay";
const fixtures = "tests/fixtures/gates/github-replay";

function authorized(token: string, init: RequestInit = {}): RequestInit {
  const headers = { accept: "application/vnd.github+json", authorization: `Bearer ${token}` };
  const json = { "content-type": "application/json", "x-github-api-version": "2022-11-28" };
  return { ...init, headers: { ...headers, ...json } };
}

const proxyEvents = (proxy: ReplayProxy, event: string) => proxy.logs().filter((line) => line.event === event);

github.describeEachSandbox("harness", (sandbox) => {
  test("M0-14/AC1 A recorded exchange replays", async () => {
    const proxy = await useGithubProxy();
    const token = await step("get an installation token", () => sandbox.installationToken());
    const before = proxy.logs().length;
    const repo = await step("GET the repo", async () => {
      const response = await fetch(`${sandbox.apiUrl}${repoPath}`, authorized(token));
      expect(response.status).toBe(200);
      return (await response.json()) as { full_name: string; default_branch?: string; owner: { type: string } };
    });
    const app = await step("GET the App", async () => {
      const response = await fetch(`${sandbox.apiUrl}/app`, authorized(sandbox.appJwt()));
      expect(response.status).toBe(200);
      return (await response.json()) as { id: unknown };
    });
    expect(repo.full_name).toBe("sandbox-owner/sandbox-repo");
    expect(repo.default_branch).toBeDefined();
    expect(typeof app.id).toBe("number");
    // M0-14/AC7: the org sandbox is owned by an Organization, the personal one by a User.
    expect(repo.owner.type).toBe(sandbox.kind === "org" ? "Organization" : "User");
    const served = proxy
      .logs()
      .slice(before)
      .filter((line) => line.event === "replay.served");
    if (isReplay) expect(served).toHaveLength(2);
    expect(proxyEvents(proxy, "replay.mismatch")).toEqual([]);
  });
});

github.describeEachSandbox("harness", () => {
  onlySandbox("org", "issue types");
  test("M0-14/AC7 An org-only scenario runs on the org sandbox alone", async () => {
    expect(await github.capabilities("org")).toEqual({ org: true, issueTypes: true });
  });
});

github.describeEachSandbox("harness", (sandbox) => {
  test("M0-14/AC8 The personal sandbox has no org and no issue types", async () => {
    const proxy = await useGithubProxy();
    const isOrg = sandbox.kind === "org";
    expect(await sandbox.capabilities()).toEqual({ org: isOrg, issueTypes: isOrg });
    const orgAnswers = proxy
      .logs()
      .filter((line) => String(line.path).startsWith("/orgs/"))
      .map((line) => line.status);
    if (isReplay) expect(orgAnswers).toEqual(isOrg ? [200, 200] : [404, 404]);
  });
});

function cassetteText(kind: string, scenarioId: string): string {
  const path = join(repoRoot, "tests/fixtures/recorded/github/harness", kind, `${scenarioId}.json`);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

github.describeEachSandbox("harness", (sandbox) => {
  test("M0-14/AC9 The read-only member can read but not write", async () => {
    const token = await sandbox.installationToken();
    const permission = await step("read the reader's permission", async () => {
      const path = `${repoPath}/collaborators/${github.reader.login}/permission`;
      const response = await fetch(`${sandbox.apiUrl}${path}`, authorized(token));
      return ((await response.json()) as { permission?: string }).permission;
    });
    // The personal sandbox can't grant Read (no such role on a personal repo), so the reader has no access there.
    expect(permission).toBe(sandbox.kind === "org" ? "read" : "none");
    // Read access may open issues on GitHub, so the probe is a write that needs push access: creating a label.
    const write = await step("write as the reader", () =>
      fetch(
        `${sandbox.apiUrl}${repoPath}/labels`,
        authorized(github.reader.token, {
          method: "POST",
          body: JSON.stringify({ name: "m0-14-reader-probe", color: "ededed" }),
        }),
      ),
    );
    // GitHub may answer 404 instead of 403 on a private repo.
    expect(sandbox.kind === "org" ? [403, 404] : [404]).toContain(write.status);
    const text = cassetteText(sandbox.kind, "M0-14-AC9");
    expect(text).not.toMatch(/gh[pousr]_[A-Za-z0-9]{16,}|github_pat_/);
    if (process.env.READER_GITHUB_TOKEN) expect(text).not.toContain(process.env.READER_GITHUB_TOKEN);
  });
});

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

async function startReceiver(): Promise<{ url: string; received: Received[]; close: () => void }> {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({ headers: request.headers, body: Buffer.concat(chunks).toString("utf8") });
      response.writeHead(202).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${String(port)}/webhooks/github`, received, close: () => server.close() };
}

function hasValidSignature({ headers, body }: Received): boolean {
  const expected = Buffer.from(`sha256=${createHmac("sha256", TEST_SECRETS.webhookSecret).update(body).digest("hex")}`);
  const actual = Buffer.from(String(headers["x-hub-signature-256"]));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

github.describeEachSandbox("harness", () => {
  test("M0-14/AC4 Webhooks replay with a valid signature", async () => {
    const proxy = await useGithubProxy();
    const receiver = await startReceiver();
    try {
      const options = { events: ["installation"], since: new Date(0), installationOnly: true, limit: 1 };
      await step("deliver the webhooks", () => github.deliverWebhooks(receiver.url, options));
      expect(receiver.received).toHaveLength(1);
      const [delivery] = receiver.received;
      expect(delivery?.headers["x-github-event"]).toBe("installation");
      expect(delivery !== undefined && hasValidSignature(delivery)).toBe(true);
      expect(delivery?.headers["x-github-delivery"]).toMatch(/^[0-9a-f-]{36}$/);
      expect(proxyEvents(proxy, "webhook.replayed")).toHaveLength(1);
    } finally {
      receiver.close();
    }
  });
});

interface ChildRun {
  status: number | null;
  output: string;
  bundles: string;
}

/** Runs the mismatch fixture in a child Vitest process, forced to replay the org sandbox. */
function runMismatchFixture(): Promise<ChildRun> {
  const bundles = join(repoRoot, "test-results", "fixture-runs", randomUUID(), "failure-bundles");
  const env = {
    ...process.env,
    CHUB_ACCEPTANCE_RUN: JSON.stringify(inject("chubRun")),
    CHUB_FAILURE_BUNDLES: bundles,
    CHUB_GITHUB_MODE: "replay",
    CHUB_SANDBOX: "org",
  };
  const args = ["exec", "vitest", "run", "--config", `${fixtures}/vitest.config.ts`, `${fixtures}/mismatch.test.ts`];
  const child = spawn("pnpm", args, { cwd: repoRoot, env });
  let output = "";
  const append = (chunk: Buffer) => {
    output += chunk.toString();
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  return new Promise((resolve) => {
    child.on("close", (status) => {
      resolve({ status, output, bundles });
    });
  });
}

test("M0-14/AC2 A request that isn't in the cassette fails the scenario", async () => {
  const { status, output, bundles } = await runMismatchFixture();
  expect(status).toBe(1);
  expect(output).toContain('proxy answered 599 {"replay":"mismatch","expected":');
  const dir = join(bundles, "FX-14__AC2");
  const summary = readFileSync(join(dir, "summary.md"), "utf8");
  expect(summary).toContain("replay.mismatch: GET /repos/sandbox-owner/sandbox-repo/issues");
  const mismatches = jsonLines(readFileSync(join(dir, "github-proxy.log.jsonl"), "utf8")).filter(
    (line) => line.event === "replay.mismatch",
  );
  // `expected` is the cassette's next unused request, or null when there is none.
  expect(mismatches[0]).toHaveProperty("expected");
  expect(mismatches).toEqual([
    expect.objectContaining({
      status: 599,
      got: { method: "GET", path: "/repos/sandbox-owner/sandbox-repo/issues", query: "" },
    }),
  ]);
});

test("M0-14/AC3 The OAuth browser leg replays with the caller's state", async () => {
  const proxy = await useGithubProxy();
  const cassettePath = join(repoRoot, fixtures, "oauth.json");
  proxy.begin({ suite: "harness", kind: "org", scenarioId: "oauth", mode: "replay", cassettePath });
  const query = new URLSearchParams({ client_id: "x", redirect_uri: "http://localhost:9999/cb", state: "abc123" });
  const response = await fetch(`${proxy.webUrl}/login/oauth/authorize?${query.toString()}`, { redirect: "manual" });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("http://localhost:9999/cb?code=REDACTED-1&state=abc123");
  // The leak check reads committed cassettes as well as recorded ones (M0-14 "Redaction").
  expect(proxy.end()).toEqual([]);
  expect(proxy.leakSources().map(({ source }) => source)).toContain(`cassette ${cassettePath}`);
});

const installationToken = "ghs_16C7e42F292c6912E7710c838347Ae178B4a";
const appJwt =
  "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJpYXQiOjE3NjQ5MDAwMDAsImV4cCI6MTc2NDkwMDYwMCwiaXNzIjoiMTIzNDUifQ." +
  "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const clientSecret = "9f2c4e1a7b3d5f60812a4c6e8b0d2f4a6c8e0b1d";
const privateKey =
  "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAu1SU1LfVLPHCozMxH2Mo4lgOEePzNm0tRgeLezV6ffAt0gun\n" +
  "VTLw7onLRnrq0/IzW7yWR7QkrmBL7jTKEn5u+qKhbwKfBstIs+bMY2Zkp18gnTxK\n-----END RSA PRIVATE KEY-----";

function rawRecording(): Cassette {
  const json = { "content-type": "application/json; charset=utf-8" };
  const exchange = (path: string, body: unknown, response: unknown) => ({
    request: { method: "POST", path, query: "", body_hash: "0".repeat(64), body },
    response: { status: 201, headers: { ...json, "set-cookie": "_gh_sess=abc; HttpOnly" }, body: response },
  });
  return {
    recorded_at: "2026-12-05T00:00:00.000Z",
    sandbox_kind: "org",
    sandbox_repo: "sandbox-owner/sandbox-repo",
    oauth: { code: "4a1d0c3e5b7f9a2c4e6d" },
    interactions: [
      exchange("/app/installations/1/access_tokens", null, {
        token: installationToken,
        expires_at: "2026-12-05T01:00Z",
      }),
      exchange(
        "/_web/login/oauth/access_token",
        `client_id=Iv1.8a61f9b3&client_secret=${clientSecret}&code=4a1d0c3e5b7f9a2c4e6d`,
        {
          access_token: "gho_16C7e42F292c6912E7710c838347Ae178B4a",
        },
      ),
      exchange(
        `${repoPath}/issues`,
        { title: "probe", body: `jwt ${appJwt} token ${installationToken}` },
        {
          user: { login: "sandbox-owner", email: "machine-user@anito.example" },
          body: `key ${privateKey} and ${TEST_SECRETS.webhookSecret}`,
        },
      ),
    ],
    webhooks: [{ event: "installation", action: "created", payload: { note: TEST_SECRETS.clientSecret } }],
  };
}

test("M0-14/AC5 Recording redacts every secret", () => {
  const redacted = redactCassette(rawRecording(), Object.values(TEST_SECRETS));
  const text = JSON.stringify(redacted, null, 2);
  const secrets = [installationToken, appJwt, clientSecret, privateKey, ...privateKey.split("\n").slice(1, -1)];
  for (const secret of [...secrets, ...Object.values(TEST_SECRETS), "machine-user@anito.example", "_gh_sess"])
    expect(text).not.toContain(secret);
  expect(text).not.toMatch(/gh[pousr]_|-----BEGIN/);
  const tokenLabel = (redacted.interactions[0]?.response.body as { token: string }).token;
  expect(tokenLabel).toMatch(/^REDACTED-\d+$/);
  expect(JSON.stringify(redacted.interactions[2]?.request.body)).toContain(`token ${tokenLabel}`);
  expect(redacted.interactions[1]?.request.body).toContain(`code=${String(redacted.oauth?.code)}`);
  expect(findLeaks([{ source: "redacted cassette", text }])).toEqual([]);
});
