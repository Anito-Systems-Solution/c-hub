// Changes a record run makes on a sandbox so GitHub sends the webhooks a scenario needs (M0-08a): a second repo
// added to and removed from the test App's installation, and the installation deleted. Record mode only: the
// cassettes keep the deliveries, so replay never touches GitHub.
import { appCredentials, appJwt, githubHeaders } from "./app-jwt.js";
import type { SandboxKind } from "./cassette.js";
import { realSandboxRepo } from "./proxy-session.js";

/**
 * Adding a repo to an installation needs a classic PAT (repo scope) of someone who administers the sandbox and
 * may manage the installation: the org's owner and the personal sandbox's owner.
 */
function adminToken(): string {
  const token = process.env.SANDBOX_ADMIN_GITHUB_TOKEN;
  if (!token)
    throw new Error(
      "recording needs SANDBOX_ADMIN_GITHUB_TOKEN: a classic PAT (repo scope) of the owner of both sandboxes",
    );
  return token;
}

interface Call {
  method: string;
  path: string;
  token: string;
  body?: unknown;
}

function call({ method, path, token, body }: Call): Promise<Response> {
  return fetch(`https://api.github.com${path}`, {
    method,
    headers: { ...githubHeaders(token), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  });
}

async function ok(request: Call): Promise<Response> {
  const response = await call(request);
  if (!response.ok)
    throw new Error(`${request.method} ${request.path} answered ${String(response.status)}: ${await response.text()}`);
  return response;
}

const jwt = () => appJwt(appCredentials("record"));

/** The test App's installation on this kind's sandbox. */
async function installationIdOf(kind: SandboxKind): Promise<number> {
  const response = await ok({ method: "GET", path: `/repos/${realSandboxRepo(kind)}/installation`, token: jwt() });
  return ((await response.json()) as { id: number }).id;
}

/** `<sandbox-repo>-second` beside the sandbox repo, created empty and private the first time. */
async function secondRepoId(kind: SandboxKind, token: string): Promise<number> {
  const [owner = "", name = ""] = realSandboxRepo(kind).split("/");
  const second = `${name}-second`;
  const existing = await call({ method: "GET", path: `/repos/${owner}/${second}`, token });
  if (existing.ok) return ((await existing.json()) as { id: number }).id;
  const path = kind === "org" ? `/orgs/${owner}/repos` : "/user/repos";
  const created = await ok({ method: "POST", path, token, body: { name: second, private: true, auto_init: true } });
  return ((await created.json()) as { id: number }).id;
}

/** Adds the second repo to the installation, then removes it: two `installation_repositories` deliveries. */
export async function addAndRemoveSecondRepo(kind: SandboxKind): Promise<void> {
  const token = adminToken();
  const installationId = await installationIdOf(kind);
  const repoId = await secondRepoId(kind, token);
  const path = `/user/installations/${String(installationId)}/repositories/${String(repoId)}`;
  await ok({ method: "PUT", path, token });
  await ok({ method: "DELETE", path, token });
}

/**
 * Uninstalls the test App from the sandbox: an `installation.deleted` delivery. The sandbox stays without the App
 * until its owner installs it again on github.com, which also gives the next recording a fresh `created` delivery.
 * Refuses without SANDBOX_ADMIN_GITHUB_TOKEN, so a recording that can't finish never uninstalls.
 */
export async function uninstallApp(kind: SandboxKind): Promise<void> {
  // Without the admin token AC4 can't record, so the run fails anyway: don't also leave the sandbox uninstalled.
  adminToken();
  await ok({ method: "DELETE", path: `/app/installations/${String(await installationIdOf(kind))}`, token: jwt() });
}
