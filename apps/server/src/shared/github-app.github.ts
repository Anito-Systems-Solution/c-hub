// chub's GitHub App (M0-08a): an App JWT from its id and private key, installation tokens through Octokit's App auth,
// and requests to CHUB_GITHUB_API_URL with a 10 s timeout and one retry on a 5xx.
import { ChubError, type Logger } from "@chub/core";
import { createAppAuth } from "@octokit/auth-app";
import { request } from "@octokit/request";

const timeoutMs = 10_000;

/** Octokit's `request`, bound to GitHub's base URL and, for an installation, its token. */
export type GithubRequest = typeof request;

export interface GithubAppCredentials {
  appId: string;
  /** The App's PEM private key; `\n` escapes are accepted. */
  privateKey: string;
  /** api.github.com, or the replay proxy. */
  apiUrl: string;
}

const statusOf = (err: unknown): number | undefined =>
  err instanceof Error && "status" in err && typeof err.status === "number" ? err.status : undefined;

/** GitHub's side of what went wrong: the HTTP status, a timeout, or a network failure. */
function githubErrorOf(err: unknown): string {
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return "timeout";
  const status = statusOf(err);
  return status === undefined ? "network_error" : `http_${String(status)}`;
}

/** CHUB_E_GITHUB_UNAVAILABLE's message, hint and GitHub's side of the failure, for the error that caused it. */
function unavailable(err: unknown) {
  return {
    message: "GitHub didn't answer chub's request.",
    hint: "GitHub retries the webhook, or redeliver it from the App's settings. Check githubstatus.com if it keeps failing.",
    details: { github_error: githubErrorOf(err) },
  };
}

/** Retries once when GitHub answers 5xx (Octokit reports a network failure as 500 too); every failure is coded. */
async function retryingOnce(send: () => Promise<Awaited<ReturnType<GithubRequest>>>) {
  try {
    return await send();
  } catch (first) {
    if ((statusOf(first) ?? 0) < 500)
      throw new ChubError("CHUB_E_GITHUB_UNAVAILABLE", { ...unavailable(first), cause: first });
    try {
      return await send();
    } catch (second) {
      throw new ChubError("CHUB_E_GITHUB_UNAVAILABLE", { ...unavailable(second), cause: second });
    }
  }
}

export class GithubApp {
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(credentials: GithubAppCredentials, logger: Logger) {
    this.request = request.defaults({
      baseUrl: credentials.apiUrl,
      headers: { "x-github-api-version": "2022-11-28" },
      request: {
        fetch: (url: string, init: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
        hook: async (send: GithubRequest, options: Parameters<GithubRequest>[0]) => {
          const startedAt = performance.now();
          const response = await retryingOnce(() => send(options));
          // `url` is the route template (`/app/installations/{installation_id}/access_tokens`), so no ids or tokens.
          // Octokit always hands a hook endpoint options, never a route string.
          const { method, url } = options as { method?: string; url?: string };
          logger.info("github.request.completed", {
            method,
            route: url,
            status: response.status,
            duration_ms: Math.round(performance.now() - startedAt),
          });
          return response;
        },
      },
    });
    this.auth = createAppAuth({ appId: credentials.appId, privateKey: credentials.privateKey, request: this.request });
  }

  private slug: Promise<string> | undefined;

  /** The App's URL slug from `GET /app`, read once and kept; a failed read isn't kept. */
  appSlug(): Promise<string> {
    this.slug ??= this.readSlug().catch((err: unknown) => {
      this.slug = undefined;
      throw err;
    });
    return this.slug;
  }

  private async readSlug(): Promise<string> {
    const { token } = await this.auth({ type: "app" });
    const response = await this.request("GET /app", { headers: { authorization: `bearer ${token}` } });
    return (response.data as { slug: string }).slug;
  }

  /** A `request` authenticated as the installation, with a fresh or cached installation token. */
  async forInstallation(installationId: number): Promise<GithubRequest> {
    const { token } = await this.auth({ type: "installation", installationId });
    return this.request.defaults({ headers: { authorization: `token ${token}` } });
  }
}
