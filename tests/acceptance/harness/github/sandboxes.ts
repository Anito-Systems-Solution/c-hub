// Both sandboxes (M0-14, ADR 0023): chub never requires an org, so every GitHub scenario runs once on the org
// sandbox and once on the personal one, each with its own cassette, placeholders and App installation.
import { beforeAll, beforeEach, describe } from "vitest";
import { appCredentials, appJwt, githubHeaders, installationToken } from "./app-jwt.js";
import { placeholder, type SandboxKind } from "./cassette.js";
import { githubMode } from "./proxy-session.js";
import { startedProxy, useGithubProxy } from "./replay-proxy.js";

export const sandboxKinds: readonly SandboxKind[] = ["org", "personal"];

/** The read-only test member: Read on the org sandbox, no access on the personal one (GitHub has no read role there). */
export interface Reader {
  /** Always the placeholder; the proxy swaps in the real login. */
  readonly login: string;
  /** `READER_GITHUB_TOKEN` in record and live; a dummy in replay, where `Authorization` is ignored. */
  readonly token: string;
}

export const reader: Reader = {
  login: placeholder.reader,
  get token() {
    if (githubMode() === "replay") return "reader-token-not-used-in-replay";
    const token = process.env.READER_GITHUB_TOKEN;
    if (!token) throw new Error("READER_GITHUB_TOKEN must be set outside replay mode");
    return token;
  },
};

/** What the sandbox's owner offers: an org at all, and org issue types (ADR 0014's label fallbacks test this). */
export interface Capabilities {
  org: boolean;
  issueTypes: boolean;
}

export interface Sandbox {
  readonly kind: SandboxKind;
  /** The proxy's GitHub API URL. */
  readonly apiUrl: string;
  /** The proxy's github.com URL. */
  readonly webUrl: string;
  readonly reader: Reader;
  /** A fresh App JWT for this scenario's mode. */
  appJwt(): string;
  /** The sandbox installation's token, fetched through the proxy. */
  installationToken(): Promise<string>;
  capabilities(): Promise<Capabilities>;
}

function sessionJwt(): string {
  return appJwt(appCredentials(startedProxy().current.mode));
}

/**
 * `GET /orgs/{owner}` and `GET /orgs/{owner}/issue-types`, in that order, with the reader's token: an org member can
 * read the org's issue types, while the test App has no "Issue types" org permission.
 */
async function capabilitiesOf(apiUrl: string): Promise<Capabilities> {
  const headers = githubHeaders(reader.token);
  const answers = (path: string) => fetch(`${apiUrl}${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  const org = await answers(`/orgs/${placeholder.owner}`);
  const issueTypes = await answers(`/orgs/${placeholder.owner}/issue-types`);
  return { org: org.status === 200, issueTypes: issueTypes.status === 200 };
}

function sandboxFor(kind: SandboxKind): Sandbox {
  return {
    kind,
    reader,
    get apiUrl() {
      return startedProxy().apiUrl;
    },
    get webUrl() {
      return startedProxy().webUrl;
    },
    appJwt: sessionJwt,
    installationToken: () => installationToken(startedProxy().apiUrl, sessionJwt()),
    capabilities: () => capabilitiesOf(startedProxy().apiUrl),
  };
}

/** The sandboxes this run covers: both, or the one `CHUB_SANDBOX` names. */
function selectedKinds(): readonly SandboxKind[] {
  const only = process.env.CHUB_SANDBOX;
  if (only === undefined || only === "") return sandboxKinds;
  if (only === "org" || only === "personal") return [only];
  throw new Error(`CHUB_SANDBOX must be org or personal, not ${only}`);
}

/** `M0-14/AC1 A recorded exchange replays` → `M0-14-AC1`. */
function cassetteIdOf(testName: string): string {
  const match = /^(\S+)\/(AC\d+)\b/.exec(testName);
  if (match) return `${match[1] ?? ""}-${match[2] ?? ""}`;
  return testName
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, 60);
}

let collectingKind: SandboxKind | undefined;

/**
 * Runs `fn`'s scenarios once per sandbox kind, in `describe("[org]")` and `describe("[personal]")`, each scenario
 * in its own proxy session on `tests/fixtures/recorded/github/<suite>/<kind>/<scenario-id>.json`.
 */
export function describeEachSandbox(suite: string, fn: (sandbox: Sandbox) => void): void {
  for (const kind of selectedKinds()) {
    describe(`[${kind}]`, () => {
      beforeAll(async () => {
        await useGithubProxy();
      });
      beforeEach(async (context) => {
        (await useGithubProxy()).begin({ suite, kind, scenarioId: cassetteIdOf(context.task.name) });
      });
      collectingKind = kind;
      try {
        fn(sandboxFor(kind));
      } finally {
        collectingKind = undefined;
      }
    });
  }
}

/** Inside `describeEachSandbox`: these scenarios only make sense on `kind`; other kinds skip them and say why. */
export function onlySandbox(kind: SandboxKind, reason: string): void {
  if (collectingKind === undefined) throw new Error("onlySandbox must be called inside describeEachSandbox");
  if (collectingKind === kind) return;
  console.log(`[${collectingKind}] skipped: ${reason}`);
  beforeEach((context) => {
    context.skip(`${reason} (${kind} sandbox only)`);
  });
}

/** `harness.github.capabilities(kind)`: the current scenario's sandbox, which must be `kind`. */
export function capabilities(kind: SandboxKind): Promise<Capabilities> {
  const proxy = startedProxy();
  if (proxy.current.kind !== kind) throw new Error(`the current scenario runs on ${proxy.current.kind}, not ${kind}`);
  return capabilitiesOf(proxy.apiUrl);
}
