// The test App's credentials (M0-14): an RS256 App JWT and an installation token, the way GitHub documents them.
import { createSign, generateKeyPairSync } from "node:crypto";
import type { GithubMode } from "./proxy-session.js";

export interface AppCredentials {
  appId: string;
  privateKey: string;
}

let replayKey: string | undefined;

/**
 * Replay ignores `Authorization`, so it signs with a throwaway key: TEST_SECRETS.appPrivateKey is a fake PEM
 * for the leak check, not a key node:crypto can sign with. Record and live use the real test App.
 */
export function appCredentials(mode: GithubMode): AppCredentials {
  if (mode === "replay") {
    replayKey ??= generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
      type: "pkcs1",
      format: "pem",
    }) as string;
    return { appId: "0", privateKey: replayKey };
  }
  const appId = process.env.TEST_APP_ID;
  const privateKey = process.env.TEST_APP_PRIVATE_KEY;
  if (!appId || !privateKey) throw new Error(`CHUB_GITHUB_MODE=${mode} needs TEST_APP_ID and TEST_APP_PRIVATE_KEY`);
  return { appId, privateKey };
}

/** chub's GitHub App as the server is given it: the test App in record and live, the throwaway key in replay. */
export function appEnvironment(mode: GithubMode): Record<string, string> {
  const { appId, privateKey } = appCredentials(mode);
  return { CHUB_GITHUB_APP_ID: appId, CHUB_GITHUB_APP_PRIVATE_KEY: privateKey };
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** An App JWT valid for ten minutes, backdated a minute against clock drift (GitHub's own guidance). */
export function appJwt({ appId, privateKey }: AppCredentials): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(privateKey);
  return `${header}.${claims}.${base64url(signature)}`;
}

/** The headers of an authenticated GitHub REST call. */
export function githubHeaders(token: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "x-github-api-version": "2022-11-28",
  };
}

async function postOrGet<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${url} answered ${String(response.status)}`);
  return (await response.json()) as T;
}

/** The sandbox installation's token, fetched through `apiUrl` (the proxy), so it is recorded and replays. */
export async function installationToken(apiUrl: string, jwt: string): Promise<string> {
  const headers = githubHeaders(jwt);
  const { id } = await postOrGet<{ id: number }>(`${apiUrl}/repos/sandbox-owner/sandbox-repo/installation`, {
    headers,
  });
  const url = `${apiUrl}/app/installations/${String(id)}/access_tokens`;
  const { token } = await postOrGet<{ token: string }>(url, { method: "POST", headers });
  return token;
}
