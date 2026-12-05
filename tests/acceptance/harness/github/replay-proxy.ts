// The replay proxy (M0-14, ADR 0011, architecture contract 6): the GitHub the system under test talks to. One
// server per test file on a random port, bound to 0.0.0.0 so the chub container reaches it as host.docker.internal.
// API calls use its root; web calls (the OAuth browser leg) use `<root>/_web`. Each scenario opens a session.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onFileEnd, onScenarioCheck, onScenarioFailure } from "../failure-bundle.js";
import { collectLogs } from "../secret-leak-check.js";
import type { RecordedRequest } from "./cassette.js";
import { ProxySession, type SessionOptions } from "./proxy-session.js";
import { describeRequest, requestLine, summaryOf } from "./request-match.js";
import { bodyText, forward, webPrefix } from "./upstream.js";

type LogLine = Record<string, unknown>;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function send(response: ServerResponse, status: number, options: { headers?: Record<string, string>; body?: string }) {
  response.writeHead(status, options.headers);
  response.end(options.body ?? "");
}

const isAuthorize = (method: string, path: string) => method === "GET" && path === `${webPrefix}/login/oauth/authorize`;
const isTokenExchange = (method: string, path: string) =>
  method === "POST" && path === `${webPrefix}/login/oauth/access_token`;

export class ReplayProxy {
  private session: ProxySession | undefined;
  private readonly fileLines: LogLine[] = [];
  private scenarioLines: LogLine[] = [];
  /** Problems outside any session (the server called GitHub between scenarios), failing the next check. */
  private orphanProblems: string[] = [];
  /** Cassettes replayed or recorded in this file, keyed by path, so the leak check reads committed ones too. */
  private readonly cassetteTexts = new Map<string, string>();

  private readonly server: Server = createServer((request, response) => {
    this.handle(request, response).catch((error: unknown) => {
      this.failRequest(response, request.url, error);
    });
  });
  private port = 0;

  async listen(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, "0.0.0.0", resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** The proxy's root on this machine: GitHub's API. */
  get apiUrl(): string {
    return `http://127.0.0.1:${String(this.port)}`;
  }

  /** github.com behind the proxy (`/_web`). */
  get webUrl(): string {
    return `${this.apiUrl}${webPrefix}`;
  }

  /** The same two URLs as a container on the run's Docker network sees them. */
  get containerUrls(): { api: string; web: string } {
    const root = `http://host.docker.internal:${String(this.port)}`;
    return { api: root, web: `${root}${webPrefix}` };
  }

  /** The current scenario's session, which must exist. */
  get current(): ProxySession {
    if (this.session === undefined) throw new Error("no GitHub proxy session: use describeEachSandbox or begin()");
    return this.session;
  }

  /** Opens a scenario's session (describeEachSandbox does this per kind). */
  begin(options: SessionOptions): ProxySession {
    this.session = new ProxySession(options);
    this.scenarioLines = [];
    this.log({ event: "session.started", mode: this.session.mode, kind: options.kind, cassette: options.scenarioId });
    return this.session;
  }

  /** Ends the session, writing its cassette in record mode, and returns the problems that fail the scenario. */
  end(): string[] {
    const problems = [...this.orphanProblems, ...(this.session?.finish() ?? [])];
    if (this.session !== undefined) this.keepCassetteText(this.session);
    this.session = undefined;
    this.orphanProblems = [];
    return problems;
  }

  /** The current scenario's proxy log lines (`replay.served`, `replay.mismatch`, `webhook.replayed`, …). */
  logs(): LogLine[] {
    return [...this.scenarioLines];
  }

  log(line: LogLine): void {
    const stamped = { at: new Date().toISOString(), ...line };
    this.scenarioLines.push(stamped);
    this.fileLines.push(stamped);
  }

  /** Everything the leak check reads: the proxy log and every cassette replayed or written in this file. */
  leakSources(): { source: string; text: string }[] {
    const text = this.fileLines.map((line) => JSON.stringify(line)).join("\n");
    const cassettes = [...this.cassetteTexts].map(([path, cassette]) => ({
      source: `cassette ${path}`,
      text: cassette,
    }));
    return [{ source: "github proxy log", text }, ...cassettes];
  }

  private keepCassetteText(session: ProxySession): void {
    const { cassettePath, savedText } = session;
    if (savedText !== undefined) this.cassetteTexts.set(cassettePath, savedText);
    else if (session.mode === "replay" && existsSync(cassettePath))
      this.cassetteTexts.set(cassettePath, readFileSync(cassettePath, "utf8"));
  }

  writeBundle(dir: string): void {
    if (this.scenarioLines.length === 0) return;
    const lines = this.scenarioLines.map((line) => `${JSON.stringify(line)}\n`).join("");
    writeFileSync(join(dir, "github-proxy.log.jsonl"), lines);
    const mismatches = this.scenarioLines.filter((line) => line.event === "replay.mismatch");
    if (mismatches.length > 0) writeFileSync(join(dir, "github-mismatches.json"), JSON.stringify(mismatches, null, 2));
  }

  async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", this.apiUrl);
    const body = await readBody(request);
    const recorded = describeRequest({ method, url, body, contentType: request.headers["content-type"] });
    const session = this.session;
    if (session === undefined) {
      this.mismatch(response, recorded, { cassette: "no GitHub proxy session" });
      return;
    }
    if (isAuthorize(method, url.pathname)) {
      this.authorize(response, url, session);
      return;
    }
    if (session.mode === "replay") {
      this.replay(response, recorded, session);
      return;
    }
    const forwarded = await forward(
      { method, pathAndQuery: url.pathname + url.search, headers: request.headers, body },
      session.placeholders,
    );
    if (session.mode === "record") this.record(session, recorded, forwarded);
    this.log({ event: `${session.mode}.forwarded`, method, path: url.pathname, status: forwarded.status });
    send(response, forwarded.status, { headers: forwarded.headers, body: bodyText(forwarded.body) });
  }

  private record(
    session: ProxySession,
    request: RecordedRequest,
    response: { status: number; headers: Record<string, string>; body: unknown },
  ): void {
    session.record({ request, response });
    const code = (request.body as { code?: unknown } | undefined)?.code;
    if (isTokenExchange(request.method, request.path) && typeof code === "string") session.recordOauthCode(code);
  }

  private replay(response: ServerResponse, request: RecordedRequest, session: ProxySession): void {
    const interaction = session.take(request);
    if (interaction === undefined) {
      session.mismatch(request);
      this.mismatch(response, request, { cassette: session.cassetteName, expected: session.expected() });
      return;
    }
    const { status, headers, body } = interaction.response;
    this.log({ event: "replay.served", method: request.method, path: request.path, status });
    send(response, status, { headers, body: bodyText(body) });
  }

  /** Answers 599; `cassette` is the cassette replayed, or why there is none. */
  private mismatch(
    response: ServerResponse,
    request: RecordedRequest,
    { cassette, expected = null }: { cassette: string; expected?: unknown },
  ): void {
    if (this.session === undefined) this.orphanProblems.push(`replay.mismatch: ${requestLine(request)} (${cassette})`);
    const answer = { replay: "mismatch", expected, got: summaryOf(request) };
    this.log({ event: "replay.mismatch", status: 599, cassette, ...answer });
    send(response, 599, { headers: { "content-type": "application/json" }, body: JSON.stringify(answer) });
  }

  /** The OAuth browser leg: replay hands back the recorded code with the caller's own state; otherwise github.com. */
  private authorize(response: ServerResponse, url: URL, session: ProxySession): void {
    if (session.mode !== "replay") {
      const location = `https://github.com/login/oauth/authorize${url.search}`;
      this.log({ event: "oauth.authorize", mode: session.mode, status: 302 });
      send(response, 302, { headers: { location } });
      return;
    }
    const code = session.cassette.oauth?.code;
    const redirectUri = url.searchParams.get("redirect_uri");
    if (code === undefined || redirectUri === null) {
      session.fail(`replay.mismatch: GET ${url.pathname} (no recorded oauth code or no redirect_uri)`);
      this.mismatch(response, describeRequest({ method: "GET", url, body: "" }), { cassette: session.cassetteName });
      return;
    }
    const location = new URL(redirectUri);
    location.searchParams.set("code", code);
    const state = url.searchParams.get("state");
    if (state !== null) location.searchParams.set("state", state);
    this.log({ event: "replay.served", method: "GET", path: url.pathname, status: 302 });
    send(response, 302, { headers: { location: location.toString() } });
  }

  private failRequest(response: ServerResponse, path: string | undefined, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.log({ event: "proxy.error", path, message });
    if (this.session === undefined) this.orphanProblems.push(`proxy.error: ${message}`);
    else this.session.fail(`proxy.error: ${message}`);
    send(response, 502, {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ proxy: "error", message }),
    });
  }

  close(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) =>
      this.server.close(() => {
        resolve();
      }),
    );
  }
}

async function startProxy(): Promise<ReplayProxy> {
  const proxy = new ReplayProxy();
  await proxy.listen();
  onScenarioCheck(() => proxy.end());
  onScenarioFailure((dir) => {
    proxy.writeBundle(dir);
  });
  collectLogs(() => proxy.leakSources());
  onFileEnd(() => proxy.close());
  return proxy;
}

let current: Promise<ReplayProxy> | undefined;
let started: ReplayProxy | undefined;

/** This file's replay proxy, started on first use; later calls return the same one. */
export async function useGithubProxy(): Promise<ReplayProxy> {
  current ??= startProxy();
  started = await current;
  return started;
}

/** The proxy once `useGithubProxy()` has resolved in this file. */
export function startedProxy(): ReplayProxy {
  if (started === undefined) throw new Error("the GitHub proxy is not started: await useGithubProxy() first");
  return started;
}
